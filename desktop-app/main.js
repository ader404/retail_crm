const electron = require('electron')
const app = electron.app
const BrowserWindow = electron.BrowserWindow
const ipcMain = electron.ipcMain
const Menu = electron.Menu
const safeStorage = electron.safeStorage
const path = require('path')
const fs = require('fs')
const { spawn } = require('child_process')
const crypto = require('crypto')
const net = require('net')
const http = require('http')
const { dialog } = require('electron')

// Load environment variables from .env file (for Keygen credentials, etc.)
const envPaths = [
  path.join(__dirname, '.env'),
  path.join(process.resourcesPath, '.env'),
  path.join(app.getAppPath(), '.env'),
];

let envLoaded = false;
for (const envPath of envPaths) {
  if (fs.existsSync(envPath)) {
    require('dotenv').config({ path: envPath });
    envLoaded = true;
    break;
  }
}
if (!envLoaded) {
  console.warn('No .env file found at:', envPaths);
}

// AppImage cannot guarantee a setuid chrome-sandbox binary, and some Linux
// hosts disable unprivileged user namespaces entirely. Apply this before
// Electron creates its zygote; renderer context isolation remains enabled.
if (process.platform === 'linux' && app.isPackaged) {
  app.commandLine.appendSwitch('no-sandbox')
}

// Enforce a single instance: two launches share userData (config.enc,
// license.json), race for the same ports, and would run concurrent database
// migrations against the same server.
const gotSingleInstanceLock = app.requestSingleInstanceLock()
if (!gotSingleInstanceLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.focus()
    }
  })
}

let mainWindow = null
let backendProcess = null
let frontendProcess = null
let configPath = null
let startingUp = false
let backendPort = 3001
let frontendPort = 3000
let deviceFingerprint = null

function getDeviceFingerprint() {
  if (deviceFingerprint) return deviceFingerprint
  try {
    const machineId = require('node-machine-id')
    deviceFingerprint = machineId.machineIdSync({ original: true })
  } catch (err) {
    // Fallback: generate from OS info
    const os = require('os')
    const hostname = os.hostname()
    const platform = os.platform()
    const cpus = os.cpus().map(c => c.model).join(',')
    deviceFingerprint = crypto.createHash('sha256').update(`${hostname}:${platform}:${cpus}`).digest('hex').slice(0, 32)
  }
  return deviceFingerprint
}

function getLicenseFilePath() {
  return path.join(app.getPath('userData'), 'license.json')
}

function base64UrlDecode(value) {
  const normalized = String(value).replace(/-/g, '+').replace(/_/g, '/')
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4)
  return Buffer.from(padded, 'base64')
}

// fetch() has no default timeout; a slow license server must never block
// startup, so all Keygen requests are bounded.
async function fetchWithTimeout(url, options = {}, timeoutMs = 10000) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(url, { ...options, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

// Keygen cryptographic license keys have the form
//   key/<base64url(payload)>.<base64url(signature)>
// where the payload is JSON that contains the license id. Plain license keys
// (e.g. "6DFB15-6597FC-...") are used verbatim.
function parseLicenseKey(input) {
  const raw = String(input || '').trim()
  const body = raw.startsWith('key/') ? raw.slice(4) : raw
  const parts = body.split('.')
  if (parts.length === 2) {
    try {
      const payload = JSON.parse(base64UrlDecode(parts[0]).toString('utf8'))
      const licenseId = payload && payload.license && payload.license.id
      if (licenseId) {
        return { raw, isCryptographic: true, licenseId, payload, signature: parts[1] }
      }
    } catch {
      // Not a cryptographic key; fall through to plain-key handling.
    }
  }
  return { raw, isCryptographic: false, key: body }
}

// Resolve an entered license key to a Keygen license resource.
//
// Cryptographic keys embed the license id in a JSON payload, but `ED25519_SIGN`
// keys embed the plain license key instead. The account's `?key=` filter
// matches the exact `key` attribute for any format, so it is used as a
// universal fallback (the `validate-key` action is unavailable to API tokens
// that lack the `license.validate` permission).
async function resolveKeygenLicense(baseUrl, accountId, headers, input) {
  const parsed = parseLicenseKey(input)

  // Cryptographic keys embed the license id in their payload.
  if (parsed.licenseId) {
    const response = await fetchWithTimeout(`${baseUrl}/v1/accounts/${accountId}/licenses/${parsed.licenseId}`, { headers })
    if (response.ok) {
      return { ok: true, resource: (await response.json()).data }
    }
    if (response.status !== 404) {
      return { ok: false, error: `License server error: ${response.status}` }
    }
  }

  // A bare UUID is a Keygen license id rather than a key.
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(parsed.raw)) {
    const response = await fetchWithTimeout(`${baseUrl}/v1/accounts/${accountId}/licenses/${parsed.raw}`, { headers })
    if (response.ok) {
      return { ok: true, resource: (await response.json()).data }
    }
    if (response.status !== 404) {
      return { ok: false, error: `License server error: ${response.status}` }
    }
  }

  // Otherwise match the exact key attribute (works for any key format). Never
  // fall back to the first license in the list — with many licenses that could
  // activate the wrong one.
  const response = await fetchWithTimeout(
    `${baseUrl}/v1/accounts/${accountId}/licenses?limit=100&key=${encodeURIComponent(parsed.raw)}`,
    { headers },
  )
  if (!response.ok) {
    return { ok: false, error: `License server error: ${response.status}` }
  }
  const data = await response.json()
  const list = Array.isArray(data.data) ? data.data : []
  const resource = list.find(l => l.attributes && l.attributes.key === parsed.raw)
  if (!resource) {
    return { ok: false, error: 'License key not found' }
  }
  return { ok: true, resource }
}

// Returns false only when the stored activation is definitively invalid (the
// license was deleted, revoked, suspended or expired). Transient errors return
// true so the backend can apply its offline grace period.
async function storedLicenseIsValid() {
  try {
    const licensePath = getLicenseFilePath()
    if (!fs.existsSync(licensePath)) return false
    const data = JSON.parse(fs.readFileSync(licensePath, 'utf8'))
    if (!data || !data.licenseKey) return false
    if (data.expiresAt && Date.now() > data.expiresAt) return false

    // Fast path: a recently validated activation is trusted locally so normal
    // launches do not wait on the license server (it revalidates periodically).
    const REVALIDATE_MS = 24 * 60 * 60 * 1000
    if (data.validatedAt && Date.now() - data.validatedAt < REVALIDATE_MS) {
      return true
    }

    const baseUrl = process.env.KEYGEN_API_URL || 'https://api.keygen.sh'
    const accountId = process.env.KEYGEN_ACCOUNT_ID
    const apiToken = process.env.KEYGEN_API_TOKEN
    if (!accountId || !apiToken) return true

    const resolved = await resolveKeygenLicense(
      baseUrl,
      accountId,
      { Accept: 'application/vnd.api+json', Authorization: `Bearer ${apiToken}` },
      data.licenseKey,
    )
    if (!resolved.ok) {
      return resolved.error !== 'License key not found'
    }

    const attrs = resolved.resource.attributes || {}
    const status = String(attrs.status || '').toUpperCase()
    if (['EXPIRED', 'SUSPENDED', 'REVOKED', 'BANNED'].includes(status)) return false
    if (attrs.suspended) return false
    if (attrs.expiry && Date.now() > new Date(attrs.expiry).getTime()) return false
    return true
  } catch {
    return true
  }
}

function databaseUrl(db) {
  const username = encodeURIComponent(db.username)
  const password = encodeURIComponent(db.password)
  const hostValue = databaseHost(db.host)
  const host = hostValue.includes(':') ? `[${hostValue}]` : hostValue
  return `mysql://${username}:${password}@${host}:${db.port}/${encodeURIComponent(db.database)}`
}

function databaseHost(host) {
  const value = String(host || '').trim()
  // MySQL installations commonly bind only IPv4. Avoid localhost resolving
  // to ::1 on Linux while still allowing users to enter a specific host.
  return value.toLowerCase() === 'localhost' || value === '::1'
    ? '127.0.0.1'
    : value
}

function bundledNodeEnv(extra = {}) {
  const env = {
    ...process.env,
    ...extra,
  }

  // Electron's executable can run ordinary Node entry points without relying
  // on npm or a system-wide Node installation on the target computer.
  if (app.isPackaged) env.ELECTRON_RUN_AS_NODE = '1'
  return env
}

function embeddedNodeArgs(entryPoint) {
  // These are trusted utility processes, not renderers. Do not pass Chromium
  // switches here: ELECTRON_RUN_AS_NODE treats them as invalid Node options.
  return [entryPoint]
}

function getConfigPath() {
  if (!configPath) {
    configPath = path.join(app.getPath('userData'), 'config.enc')
  }
  return configPath
}

function getLogPath() {
  const logDir = path.join(app.getPath('userData'), 'logs')
  fs.mkdirSync(logDir, { recursive: true })
  return path.join(logDir, 'desktop.log')
}

function log(message) {
  const line = `[${new Date().toISOString()}] ${message}`
  console.log(line)
  try {
    fs.appendFileSync(getLogPath(), `${line}\n`)
  } catch (err) {
    console.error('Failed to write desktop log:', err)
  }
}

function pipeProcessLogs(name, proc) {
  proc.stdout.on('data', d => log(`${name}: ${d.toString().trimEnd()}`))
  proc.stderr.on('data', d => log(`${name}: ${d.toString().trimEnd()}`))
  proc.on('error', err => log(`${name} process error: ${err.stack || err.message}`))
  proc.on('exit', (code, signal) => {
    if (code !== 0) log(`${name} exited unexpectedly (code ${code}, signal ${signal || 'none'})`)
  })
}

// Rejects if the spawned process dies before the startup timeout elapses, so a
// crashed backend/frontend surfaces as an error dialog instead of an
// indefinitely blank window.
function watchEarlyExit(name, proc, reject, timeoutMs) {
  const timer = setTimeout(() => {
    proc.removeListener('exit', onExit)
  }, timeoutMs)
  function onExit(code, signal) {
    clearTimeout(timer)
    reject(new Error(
      `${name} exited during startup (code ${code}, signal ${signal || 'none'}). See ${getLogPath()}`
    ))
  }
  proc.once('exit', onExit)
}

function isPortAvailable(port, host = '127.0.0.1') {
  return new Promise(resolve => {
    const server = net.createServer()
    server.once('error', () => resolve(false))
    server.once('listening', () => {
      server.close(() => resolve(true))
    })
    server.listen(port, host)
  })
}

async function findAvailablePort(preferredPort) {
  for (let port = preferredPort; port < preferredPort + 20; port += 1) {
    if (await isPortAvailable(port)) return port
  }
  throw new Error(`No available local port found from ${preferredPort} to ${preferredPort + 19}`)
}

function waitForTcp(port, label, timeoutMs = 90000) {
  const started = Date.now()

  return new Promise((resolve, reject) => {
    const attempt = () => {
      const socket = net.createConnection({ host: '127.0.0.1', port })
      socket.once('connect', () => {
        socket.destroy()
        resolve()
      })
      socket.once('error', () => {
        socket.destroy()
        if (Date.now() - started > timeoutMs) {
          reject(new Error(`${label} did not become reachable on port ${port}. See ${getLogPath()}`))
        } else {
          setTimeout(attempt, 500)
        }
      })
    }

    attempt()
  })
}

function waitForHttp(url, label, timeoutMs = 90000) {
  const started = Date.now()

  return new Promise((resolve, reject) => {
    const attempt = () => {
      const req = http.get(url, res => {
        // Any response below 500 means a server is genuinely answering.
        // 5xx (or an empty/aborted reply) is treated as not-ready so a
        // half-started server never yields a blank window.
        if (res.statusCode && res.statusCode < 500) {
          res.resume()
          resolve()
        } else {
          res.resume()
          retryOrFail(`${label} responded with HTTP ${res.statusCode}`)
        }
      })

      const retryOrFail = reason => {
        req.destroy()
        if (Date.now() - started > timeoutMs) {
          reject(new Error(`${label} was not reachable at ${url} (${reason}). See ${getLogPath()}`))
        } else {
          setTimeout(attempt, 500)
        }
      }

      req.once('error', err => retryOrFail(err.code || err.message))
      req.setTimeout(5000, () => req.destroy())
    }

    attempt()
  })
}

function saveConfig(data) {
  const encrypted = safeStorage.encryptString(JSON.stringify(data))
  fs.writeFileSync(getConfigPath(), encrypted)
}

function loadConfig() {
  const p = getConfigPath()
  if (!fs.existsSync(p)) return null
  const encrypted = fs.readFileSync(p)
  return JSON.parse(safeStorage.decryptString(encrypted))
}

function configExists() {
  return fs.existsSync(getConfigPath())
}

function licenseFileExists() {
  return fs.existsSync(getLicenseFilePath())
}

function createSetupWindow({ licenseOnly = false } = {}) {
  mainWindow = new BrowserWindow({
    width: 1000,
    height: 660,
    backgroundColor: '#0B0E14',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
    },
    autoHideMenuBar: true,
  })
  mainWindow.once('ready-to-show', () => mainWindow.show())
  mainWindow.webContents.on('did-fail-load', (_e, code, desc, url) => {
    log(`Setup window failed to load ${url}: ${code} ${desc}`)
    dialog.showErrorBox('Retail CRM setup failed to load', `${code} ${desc}\n\nLog file:\n${getLogPath()}`)
  })
  const loadOptions = licenseOnly ? { query: { mode: 'license' } } : undefined
  mainWindow.loadFile(path.join(__dirname, 'setup.html'), loadOptions)
}

function createMainWindow() {
  const apiUrl = `http://127.0.0.1:${backendPort}/api`
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    backgroundColor: '#0B0E14',
    show: false,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'runtime-preload.js'),
      additionalArguments: [`--retail-crm-api-url=${apiUrl}`],
      // AppImage builds cannot reliably provide Chromium's setuid sandbox on
      // all Linux hosts. Keep it enabled on Windows; Linux still retains
      // context isolation and disabled Node integration.
      sandbox: process.platform !== 'linux',
    },
    autoHideMenuBar: true,
  })
  mainWindow.once('ready-to-show', () => mainWindow.show())
  mainWindow.webContents.on('did-fail-load', (_e, code, desc, url) => {
    log(`Main window failed to load ${url}: ${code} ${desc}`)
    dialog.showErrorBox('Retail CRM failed to load', `${code} ${desc}\n\nLog file:\n${getLogPath()}`)
  })
  mainWindow.loadURL(`http://127.0.0.1:${frontendPort}/`)
}

async function startBackend(db, jwt, onEarlyExit, backendPortToUse) {
  const dbUrl = databaseUrl(db)
  backendPort = backendPortToUse || await findAvailablePort(Number(db.backendPort) || 3001)

  // Determine backend path based on whether we're packaged or in development
  const backendPath = app.isPackaged
    ? path.join(process.resourcesPath, 'backend')
    : path.join(__dirname, '../backend')

  const command = app.isPackaged ? process.execPath : 'npm'
  // The packaged backend is assembled with its compiled output flattened at the
  // root (see scripts/prepare-resources.js), so main.js lives at <backend>/src/main.js.
  const args = app.isPackaged
    ? embeddedNodeArgs(path.join(backendPath, 'src', 'main.js'))
    : ['run', 'start:dev']

  const isWindows = process.platform === 'win32'
  backendProcess = spawn(command, args, {
    cwd: backendPath,
    shell: isWindows && !app.isPackaged,  // npm.cmd needs shell on Windows
    env: bundledNodeEnv({
      DATABASE_URL: dbUrl,
      JWT_SECRET: jwt,
      // The install directory is read-only in a packaged app, so uploaded files
      // (e.g. product images) must be written to the per-user data directory.
      UPLOADS_DIR: path.join(app.getPath('userData'), 'uploads'),
      LICENSE_PUBLIC_KEY: process.env.LICENSE_PUBLIC_KEY,
      LICENSE_FILE_PATH: getLicenseFilePath(),
      DEVICE_FINGERPRINT: getDeviceFingerprint(),
      KEYGEN_ACCOUNT_ID: process.env.KEYGEN_ACCOUNT_ID,
      KEYGEN_API_TOKEN: process.env.KEYGEN_API_TOKEN,
      KEYGEN_API_URL: process.env.KEYGEN_API_URL || 'https://api.keygen.sh',
      NODE_ENV: app.isPackaged ? 'production' : process.env.NODE_ENV || 'development',
      HOSTED_DEPLOYMENT: 'false',
      PORT: String(backendPort),
      HOST: '127.0.0.1',
      FRONTEND_ORIGIN: `http://127.0.0.1:${frontendPort}`,
      ENABLE_SWAGGER: app.isPackaged ? 'false' : process.env.ENABLE_SWAGGER || 'true',
    }),
  })

  pipeProcessLogs('Backend', backendProcess)
  if (onEarlyExit) watchEarlyExit('Backend', backendProcess, onEarlyExit, 90000)
  return backendPort
}

async function startFrontend(onEarlyExit, frontendPortToUse) {
  frontendPort = frontendPortToUse || await findAvailablePort(Number(process.env.FRONTEND_PORT) || 3000)

  // Determine frontend path based on whether we're packaged or in development
  const frontendPath = app.isPackaged
    ? path.join(process.resourcesPath, 'frontend')
    : path.join(__dirname, '../frontend')

  const command = app.isPackaged ? process.execPath : 'npm'
  const args = app.isPackaged
    ? embeddedNodeArgs(path.join(frontendPath, 'server.js'))
    : ['run', 'dev']

  const isWindows = process.platform === 'win32'
  frontendProcess = spawn(command, args, {
    cwd: frontendPath,
    shell: isWindows && !app.isPackaged,  // npm.cmd needs shell on Windows
    env: bundledNodeEnv({
      NEXT_PUBLIC_API_URL: `http://127.0.0.1:${backendPort}/api`,
      PORT: String(frontendPort),
      HOSTNAME: '127.0.0.1',
    }),
  })

  pipeProcessLogs('Frontend', frontendProcess)
  if (onEarlyExit) watchEarlyExit('Frontend', frontendProcess, onEarlyExit, 90000)
  return frontendPort
}

// Applies pending Prisma migrations. Shared by the setup wizard and by normal
// startup, so an updated app always brings the database schema up to date
// before the backend serves traffic.
async function runMigrations(db) {
  const dbUrl = databaseUrl(db)

  const backendPath = app.isPackaged
    ? path.join(process.resourcesPath, 'backend')
    : path.join(__dirname, '../backend')

  return new Promise((resolve, reject) => {
    let output = ''
    let errorOutput = ''

    const command = app.isPackaged ? process.execPath : 'npx'
    // Resolve the Prisma CLI entry point directly: the node_modules/.bin shim
    // is a shell script that cannot be executed by Electron running as Node.
    const args = app.isPackaged
      ? embeddedNodeArgs(path.join(backendPath, 'node_modules', 'prisma', 'build', 'index.js')).concat(['migrate', 'deploy'])
      : ['prisma', 'migrate', 'deploy']
    const isWindows = process.platform === 'win32'
    const proc = spawn(command, args, {
      cwd: backendPath,
      shell: isWindows && !app.isPackaged,  // npx.cmd needs shell on Windows
      env: bundledNodeEnv({ DATABASE_URL: dbUrl })
    })

    proc.stdout.on('data', (data) => {
      output += data.toString()
      log(`Migration: ${data.toString().trimEnd()}`)
    })

    proc.stderr.on('data', (data) => {
      errorOutput += data.toString()
      log(`Migration Error: ${data.toString().trimEnd()}`)
    })

    proc.on('close', code => {
      if (code === 0) {
        resolve({ success: true })
      } else {
        reject(new Error(`Schema push failed (code ${code}): ${errorOutput || output}`))
      }
    })

    const timeoutHandle = setTimeout(() => {
      proc.kill()
      reject(new Error('Schema push timeout after 3 minutes'))
    }, 180000)

    // Clear timeout on normal exit
    proc.on('close', () => clearTimeout(timeoutHandle))
  })
}

async function startApplication(cfg) {
  startingUp = true
  try {
    let reportStartupFailure
    const startupFailed = new Promise((_, reject) => {
      reportStartupFailure = reject
    })

    // Coordinate port selection: pick frontend first, then backend avoiding frontend's port
    frontendPort = await findAvailablePort(Number(cfg.frontendPort) || 3000)
    // Pick backend port starting from preferred, skipping the frontend port
    backendPort = await findAvailablePort(Number(cfg.database?.backendPort) || 3001)
    // If backend port collides with frontend, find next available
    if (backendPort === frontendPort) {
      backendPort = await findAvailablePort(frontendPort + 1)
    }

    // Bring the database schema up to date before serving traffic. When the
    // schema is already current this returns almost instantly.
    try {
      await runMigrations(cfg.database)
    } catch (err) {
      // Non-fatal: the backend will surface real errors per-request, and a
      // transient database hiccup must not block the whole app.
      log(`Startup migration warning: ${err.message}`)
    }

    await startBackend(cfg.database, cfg.jwtSecret, err => {
      log(`Startup aborted: ${err.message}`)
      reportStartupFailure(err)
    }, backendPort)
    await startFrontend(err => {
      log(`Startup aborted: ${err.message}`)
      reportStartupFailure(err)
    }, frontendPort)
    await Promise.race([
      (async () => {
        await waitForTcp(backendPort, 'Backend API')
        await waitForHttp(`http://127.0.0.1:${frontendPort}`, 'Frontend')
      })(),
      startupFailed,
    ])
    createMainWindow()
  } finally {
    startingUp = false
  }
}

app.on('ready', async () => {
  // Create Application Menu
  const template = [
    {
      label: 'File',
      submenu: [
{
            label: 'Backup Database...',
            click: async () => {
              const { dialog } = require('electron')
              const cfg = loadConfig()
              if (!cfg) return dialog.showErrorBox('Error', 'No configuration found.')
              
              const result = await dialog.showSaveDialog(mainWindow, {
                title: 'Save Database Backup',
                defaultPath: `retail_crm_backup_${new Date().toISOString().slice(0, 10)}.sql`,
                filters: [{ name: 'SQL Files', extensions: ['sql'] }]
              })
        
              if (result.canceled || !result.filePath) return
        
              const { spawn } = require('child_process')
              const db = cfg.database
              const host = databaseHost(db.host)
              const args = ['-h', host, '-P', String(db.port), '-u', db.username]
              if (db.password) args.push(`-p${db.password}`)
              args.push(db.database)
              
              try {
                await new Promise((resolve, reject) => {
                  const proc = spawn('mysqldump', args, {
                    stdio: ['ignore', 'pipe', 'pipe'],
                    env: { ...process.env, MYSQL_PWD: db.password || '' }
                  })
                  const output = fs.createWriteStream(result.filePath)
                  proc.stdout.pipe(output)
                  proc.on('error', reject)
                  proc.on('close', code => {
                    if (code === 0) resolve()
                    else reject(new Error(`mysqldump exited with code ${code}`))
                  })
                })
                dialog.showMessageBox(mainWindow, { type: 'info', title: 'Backup Successful', message: 'Database backed up successfully.' })
              } catch (err) {
                dialog.showErrorBox('Backup Failed', err.message)
              }
            }
          },
{
            label: 'Restore Database...',
            click: async () => {
              const { dialog } = require('electron')
              const cfg = loadConfig()
              if (!cfg) return dialog.showErrorBox('Error', 'No configuration found.')
        
              const result = await dialog.showOpenDialog(mainWindow, {
                title: 'Select Database Backup to Restore',
                filters: [{ name: 'SQL Files', extensions: ['sql'] }],
                properties: ['openFile']
              })
        
              if (result.canceled || !result.filePaths.length) return
        
              const { spawn } = require('child_process')
              const db = cfg.database
              const host = databaseHost(db.host)
              const args = ['-h', host, '-P', String(db.port), '-u', db.username]
              if (db.password) args.push(`-p${db.password}`)
              args.push(db.database)
              
              try {
                await new Promise((resolve, reject) => {
                  const proc = spawn('mysql', args, {
                    stdio: ['pipe', 'pipe', 'pipe'],
                    env: { ...process.env, MYSQL_PWD: db.password || '' }
                  })
                  const input = fs.createReadStream(result.filePaths[0])
                  input.pipe(proc.stdin)
                  proc.on('error', reject)
                  proc.on('close', code => {
                    if (code === 0) resolve()
                    else reject(new Error(`mysql exited with code ${code}`))
                  })
                })
                dialog.showMessageBox(mainWindow, { type: 'info', title: 'Restore Successful', message: 'Database restored successfully.' })
              } catch (err) {
                dialog.showErrorBox('Restore Failed', err.message)
              }
            }
          },
        { type: 'separator' },
        {
          label: 'Exit',
          click: () => app.quit()
        }
      ]
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' }
      ]
    },
    {
      label: 'Settings',
      submenu: [
        {
          label: 'Reset Configuration (Requires Restart)',
          click: async () => {
            const { dialog } = require('electron')
            const response = await dialog.showMessageBox(mainWindow, {
              type: 'warning',
              buttons: ['Cancel', 'Reset Configuration'],
              title: 'Confirm Reset',
              message: 'Are you sure you want to reset the configuration? The app will restart and prompt for setup again. Your database data will NOT be deleted.'
            })
            if (response.response === 1) {
              try {
                if (configExists()) fs.unlinkSync(getConfigPath())
                app.relaunch()
                app.exit(0)
              } catch (err) {
                dialog.showErrorBox('Reset Failed', err.message)
              }
            }
          }
        }
      ]
    }
  ]
  const menu = Menu.buildFromTemplate(template)
  Menu.setApplicationMenu(menu)

  // Register IPC handlers
  ipcMain.handle('system:preflight', async (event) => {
    const send = r => { try { event.sender.send('preflight:update', r) } catch {} }
    const results = []
    const add = (id, label, status, detail) => {
      const r = { id, label, status, detail }
      results.push(r)
      send(r)
      return r
    }

    // 1. Runtime
    add('runtime', 'Application runtime', 'pass',
      `Electron ${process.versions.electron} · Node ${process.versions.node}`)

    // 2. Bundled components
    const backendPath = app.isPackaged
      ? path.join(process.resourcesPath, 'backend')
      : path.join(__dirname, '../backend')
    const frontendPath = app.isPackaged
      ? path.join(process.resourcesPath, 'frontend')
      : path.join(__dirname, '../frontend')
    const required = [
      ['API server', path.join(backendPath, 'src', 'main.js')],
      ['Web server', path.join(frontendPath, 'server.js')],
    ]
    const missing = required.filter(([, p]) => !fs.existsSync(p))
    add('components', 'Application components',
      missing.length ? 'fail' : 'pass',
      missing.length
        ? `Missing: ${missing.map(([n]) => n).join(', ')}`
        : 'API server and web server bundles found')

    // 3. Database schema (migrations bundled)
    const migrationsDir = path.join(backendPath, 'prisma', 'migrations')
    let hasMigrations = false
    try {
      hasMigrations = fs.readdirSync(migrationsDir).some(d =>
        fs.existsSync(path.join(migrationsDir, d, 'migration.sql')))
    } catch {}
    add('schema', 'Database schema files',
      hasMigrations ? 'pass' : 'fail',
      hasMigrations ? 'Migration bundle found' : 'No migrations found — installation cannot create tables')

    // 4. Database driver
    let driverOk = true, driverErr = ''
    try { require('mysql2/promise') } catch (err) { driverOk = false; driverErr = err.message }
    add('dbdriver', 'Database driver',
      driverOk ? 'pass' : 'fail',
      driverOk ? 'mysql2 loaded successfully' : driverErr)

    // 5. Writable data directory
    let dirOk = true, dirErr = ''
    const dataDir = app.getPath('userData')
    try {
      fs.mkdirSync(path.join(dataDir, 'uploads'), { recursive: true })
      fs.accessSync(dataDir, fs.constants.W_OK)
    } catch (err) { dirOk = false; dirErr = err.message }
    add('datadir', 'Data directory',
      dirOk ? 'pass' : 'fail',
      dirOk ? `${dataDir} (writable)` : dirErr)

    // 6. Network ports
    let apiPort = null, webPort = null
    try { apiPort = await findAvailablePort(3001) } catch {}
    try { webPort = await findAvailablePort(3000) } catch {}
    const portsOk = Boolean(apiPort && webPort)
    add('ports', 'Network ports',
      portsOk ? 'pass' : 'fail',
      portsOk
        ? `API :${apiPort} · Web :${webPort} (auto-selected)`
        : 'No free ports in range 3000–3019')

    return results
  })

  ipcMain.handle('database:test', async (_e, cfg) => {
    try {
      const mysql = require('mysql2/promise')

      // First connect without database to create it if needed
      const conn = await mysql.createConnection({
        host: databaseHost(cfg.host),
        port: cfg.port,
        user: cfg.username,
        password: cfg.password,
      })

      // Create database if it doesn't exist
      // Database names cannot be parameterized; quote embedded backticks so a
      // value supplied by the setup window cannot alter this statement.
      const escapedDatabaseName = String(cfg.database).replace(/`/g, '``')
      await conn.query(`CREATE DATABASE IF NOT EXISTS \`${escapedDatabaseName}\``)

      await conn.end()

      // Now test connection to the specific database
      const dbConn = await mysql.createConnection({
        host: databaseHost(cfg.host),
        port: cfg.port,
        user: cfg.username,
        password: cfg.password,
        database: cfg.database,
      })
      await dbConn.end()

      return { success: true }
    } catch (err) {
      if (err.code === 'ECONNREFUSED') {
        return {
          success: false,
          error: `MySQL is not running or is unreachable at ${databaseHost(cfg.host)}:${cfg.port}. Start MySQL and try again.`,
        }
      }
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle('database:migrate', async (_e, cfg) => {
    try {
      return await runMigrations(cfg)
    } catch (err) {
      log(`Migration failed: ${err.stack || err.message}`)
      throw err
    }
  })

  ipcMain.handle('db:createAdmin', async (_e, data) => {
    try {
      // Pure-JS bcrypt: identical $2a/$2b hashes to the backend's bcryptjs, and
      // unlike the native bcrypt module it cannot be packaged with the wrong
      // platform's binary (an earlier Linux build had shipped an ELF bcrypt on
      // Windows, which failed to load as "not a valid Win32 application").
      const bcrypt = require('bcryptjs')
      const mysql = require('mysql2/promise')

      // Use the dbConfig passed from the wizard
      const dbConfig = data.dbConfig

      const conn = await mysql.createConnection({
        host: databaseHost(dbConfig.host),
        port: dbConfig.port,
        user: dbConfig.username,
        password: dbConfig.password,
        database: dbConfig.database,
      })

      const hash = await bcrypt.hash(data.password, 12)

      await conn.execute(
        `INSERT INTO users (id, name, email, password, role, locale, isActive, createdAt, updatedAt)
         VALUES (?, ?, ?, ?, 'SUPER_ADMIN', ?, true, NOW(), NOW())`,
        [crypto.randomBytes(12).toString('base64url'), data.name, data.email, hash, data.locale || 'ar']
      )

      await conn.end()
      return { success: true }
    } catch (err) {
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle('database:backup', async () => {
    try {
      const cfg = loadConfig()
      if (!cfg || !cfg.database) throw new Error('No database configuration found')

      const { dialog } = require('electron')
      const result = await dialog.showSaveDialog(mainWindow, {
        title: 'Save Database Backup',
        defaultPath: `retail_crm_backup_${new Date().toISOString().slice(0, 10)}.sql`,
        filters: [{ name: 'SQL Files', extensions: ['sql'] }]
      })

      if (result.canceled || !result.filePath) return { success: false, canceled: true }

      const { spawn } = require('child_process')
      const db = cfg.database
      const host = databaseHost(db.host)
      const args = ['-h', host, '-P', String(db.port), '-u', db.username]
      if (db.password) args.push(`-p${db.password}`)
      args.push(db.database)
      
      await new Promise((resolve, reject) => {
        const proc = spawn('mysqldump', args, {
          stdio: ['ignore', 'pipe', 'pipe'],
          env: { ...process.env, MYSQL_PWD: db.password || '' }
        })
        const output = fs.createWriteStream(result.filePath)
        proc.stdout.pipe(output)
        proc.on('error', reject)
        proc.on('close', code => {
          if (code === 0) resolve()
          else reject(new Error(`mysqldump exited with code ${code}`))
        })
      })
      return { success: true, filePath: result.filePath }
    } catch (err) {
      log(`Backup failed: ${err.stack || err.message}`)
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle('database:restore', async () => {
    try {
      const cfg = loadConfig()
      if (!cfg || !cfg.database) throw new Error('No database configuration found')

      const { dialog } = require('electron')
      const result = await dialog.showOpenDialog(mainWindow, {
        title: 'Select Database Backup to Restore',
        filters: [{ name: 'SQL Files', extensions: ['sql'] }],
        properties: ['openFile']
      })

      if (result.canceled || !result.filePaths.length) return { success: false, canceled: true }
      const filePath = result.filePaths[0]

      const { spawn } = require('child_process')
      const db = cfg.database
      const host = databaseHost(db.host)
      const args = ['-h', host, '-P', String(db.port), '-u', db.username]
      if (db.password) args.push(`-p${db.password}`)
      args.push(db.database)
      
      await new Promise((resolve, reject) => {
        const proc = spawn('mysql', args, {
          stdio: ['pipe', 'pipe', 'pipe'],
          env: { ...process.env, MYSQL_PWD: db.password || '' }
        })
        const input = fs.createReadStream(filePath)
        input.pipe(proc.stdin)
        proc.on('error', reject)
        proc.on('close', code => {
          if (code === 0) resolve()
          else reject(new Error(`mysql exited with code ${code}`))
        })
      })
      return { success: true }
    } catch (err) {
      log(`Restore failed: ${err.stack || err.message}`)
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle('config:reset', async () => {
    try {
      if (configExists()) {
        fs.unlinkSync(getConfigPath())
      }
      app.relaunch()
      app.exit(0)
      return { success: true }
    } catch (err) {
      log(`Config reset failed: ${err.stack || err.message}`)
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle('license:validate', async (_e, licenseKey) => {
    try {
      if (!licenseKey || !licenseKey.trim()) {
        return { success: false, error: 'License key is required' }
      }

      const baseUrl = process.env.KEYGEN_API_URL || 'https://api.keygen.sh'
      const accountId = process.env.KEYGEN_ACCOUNT_ID
      const apiToken = process.env.KEYGEN_API_TOKEN

      if (!accountId || !apiToken) {
        return { success: false, error: 'License server not configured' }
      }

      const parsed = parseLicenseKey(licenseKey)
      const requestHeaders = {
        'Accept': 'application/vnd.api+json',
        'Authorization': `Bearer ${apiToken}`,
      }

      const resolved = await resolveKeygenLicense(baseUrl, accountId, requestHeaders, licenseKey)
      if (!resolved.ok) {
        return { success: false, error: resolved.error }
      }

      const resource = resolved.resource
      const attrs = resource.attributes || {}
      const licenseId = resource.id
      const policyId = (resource.relationships && resource.relationships.policy && resource.relationships.policy.data && resource.relationships.policy.data.id) || null

      // Check license status and expiry
      const status = String(attrs.status || '').toUpperCase()
      if (['EXPIRED', 'SUSPENDED', 'REVOKED', 'BANNED'].includes(status)) {
        return { success: false, error: `License ${status.toLowerCase()}` }
      }
      if (attrs.suspended) {
        return { success: false, error: 'License suspended' }
      }
      if (attrs.expiry && Date.now() > new Date(attrs.expiry).getTime()) {
        return { success: false, error: 'License has expired' }
      }

      const maxMachines = typeof attrs.maxMachines === 'number' ? attrs.maxMachines : null

      // Device binding: register this machine against the license (idempotent).
      const machineId = require('node-machine-id')
      const deviceFingerprint = await machineId.machineId({ original: true })

      // Bind the device whenever we have a license id, regardless of the seat
      // cap (null means unlimited — the device should still be registered).
      if (licenseId) {
        // Machines are created at the account level with a license relationship;
        // the nested /licenses/{id}/machines route only supports listing.
        const machineResponse = await fetchWithTimeout(`${baseUrl}/v1/accounts/${accountId}/machines`, {
          method: 'POST',
          headers: { ...requestHeaders, 'Content-Type': 'application/vnd.api+json' },
          body: JSON.stringify({
            data: {
              type: 'machines',
              attributes: {
                fingerprint: deviceFingerprint,
                name: require('os').hostname(),
              },
              relationships: {
                license: { data: { type: 'licenses', id: licenseId } },
              },
            },
          }),
        })

        if (!machineResponse.ok && machineResponse.status !== 409 && machineResponse.status !== 422) {
          const errData = await machineResponse.json().catch(() => ({}))
          const detail = (errData.errors && errData.errors[0] && errData.errors[0].detail) || `Machine registration failed (${machineResponse.status})`
          return { success: false, error: detail }
        }

        if (machineResponse.status === 422) {
          const errData = await machineResponse.json().catch(() => ({}))
          const detail = (errData.errors && errData.errors[0] && errData.errors[0].detail) || ''
          // A machine with this fingerprint already exists — treat as success.
          if (!/already|exists|taken/i.test(detail)) {
            return { success: false, error: detail || 'License device limit reached' }
          }
        }
      }

      // Save license locally for offline validation
      const licenseData = {
        licenseKey: parsed.raw,
        licenseId,
        product: attrs.name || 'ADERUIX POS',
        policy: policyId || 'Standard',
        issuedAt: Date.now(),
        expiresAt: attrs.expiry ? new Date(attrs.expiry).getTime() : null,
        features: (attrs.metadata && attrs.metadata.features) || ['pos', 'reports', 'inventory', 'users'],
        maxDevices: maxMachines,
        deviceFingerprint,
        validatedAt: Date.now(),
      }

      // Persist the activation for the backend, which reads it via
      // LICENSE_FILE_PATH at every startup.
      fs.writeFileSync(getLicenseFilePath(), JSON.stringify(licenseData, null, 2))

      // During a first-run setup no configuration exists yet — it is written by
      // setup:complete after the database/admin steps, so absence of a config is
      // not an error here. Only refresh the stored copy when one already exists
      // (activation-only mode).
      const cfg = loadConfig()
      if (cfg) {
        cfg.license = licenseData
        saveConfig(cfg)
      }

      return { success: true, license: licenseData }
    } catch (err) {
      log(`License validation failed: ${err.stack || err.message}`)
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle('setup:complete', async (_e, cfg) => {
    // Keep a reference to the setup window so it can be closed only AFTER the
    // application has started; closing earlier destroyed the renderer that was
    // awaiting this result, leaving an invisible zombie app on failure.
    const setupWindow = mainWindow
    try {
      if (!cfg.jwtSecret) {
        cfg.jwtSecret = crypto.randomBytes(64).toString('hex')
      }

      await startApplication(cfg)

      // Only save config after successful startup
      saveConfig(cfg)

      if (setupWindow && !setupWindow.isDestroyed()) setupWindow.close()

      return { success: true }
    } catch (err) {
      log(`Setup completion failed: ${err.stack || err.message}`)
      return { success: false, error: err.message }
    }
  })

  // Activation-only completion: used when a configuration already exists but the
  // license was never activated. Reuses the saved database/JWT configuration and
  // launches the app once a valid license has been written.
  ipcMain.handle('setup:complete-license-only', async () => {
    const setupWindow = mainWindow
    try {
      const cfg = loadConfig()
      if (!cfg) {
        return { success: false, error: 'No saved configuration found. Please run the full setup.' }
      }

      await startApplication(cfg)

      if (setupWindow && !setupWindow.isDestroyed()) setupWindow.close()

      return { success: true }
    } catch (err) {
      log(`License activation failed: ${err.stack || err.message}`)
      return { success: false, error: err.message }
    }
  })

  // Start app
  if (!configExists()) {
    createSetupWindow()
  } else if (!licenseFileExists()) {
    // Configuration exists but activation never completed (for example an
    // installation created by a build that predates the licensing step).
    // Reopen the wizard in activation-only mode so the license gate can be
    // satisfied without redoing the database and admin setup.
    createSetupWindow({ licenseOnly: true })
  } else if (!(await storedLicenseIsValid())) {
    // The stored activation is no longer valid (the license was deleted,
    // revoked, suspended or expired in Keygen). Reopen activation instead of
    // letting the backend crash on startup.
    log('Stored license is no longer valid; reopening activation.')
    createSetupWindow({ licenseOnly: true })
  } else {
    try {
      const cfg = loadConfig()
      await startApplication(cfg)
    } catch (err) {
      log(`Startup failed: ${err.stack || err.message}`)
      dialog.showErrorBox('Retail CRM startup failed', `${err.message}\n\nLog file:\n${getLogPath()}`)
      // Kill child servers before quitting, otherwise they keep ports
      // 3000/3001 occupied and break the next launch.
      if (backendProcess) backendProcess.kill()
      if (frontendProcess) frontendProcess.kill()
      backendProcess = null
      frontendProcess = null
      app.quit()
    }
  }
})

app.on('window-all-closed', () => {
  // While transitioning from the setup window to the main window there is a
  // moment with zero open windows; quitting here would kill the backend and
  // frontend processes that were just started for the main window.
  if (startingUp) return
  if (backendProcess) backendProcess.kill()
  if (frontendProcess) frontendProcess.kill()
  app.quit()
})
