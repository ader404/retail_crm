#!/usr/bin/env node
/**
 * Assembles the self-contained runtime resources that are bundled into the
 * packaged desktop app.
 *
 * This monorepo is an npm workspace, so dependencies are hoisted to the
 * monorepo root node_modules. The backend and frontend therefore do NOT have
 * usable node_modules of their own. electron-builder's extraResources can only
 * copy static directories, so before packaging we:
 *
 *   1. Backend: copy the compiled output + prisma schema/migrations into
 *      build/backend and install a production-only dependency tree there
 *      (without workspace hoisting), then generate the Prisma client.
 *   2. Frontend: copy the Next.js standalone server, its traced node_modules,
 *      static assets and public files into build/frontend.
 *
 * Result layout:
 *   build/backend/{src/main.js, prisma, node_modules, package.json}
 *   build/frontend/{server.js, .next, public, node_modules, package.json}
 */

const fs = require('fs')
const path = require('path')
const { spawnSync } = require('child_process')

const desktopDir = path.join(__dirname, '..')
const repoRoot = path.join(desktopDir, '..')
const buildDir = path.join(desktopDir, 'build')
const backendDest = path.join(buildDir, 'backend')
const frontendDest = path.join(buildDir, 'frontend')

const backendSrcDir = path.join(repoRoot, 'backend')
const frontendSrcDir = path.join(repoRoot, 'frontend')

function log(msg) {
  console.log(`[prepare-resources] ${msg}`)
}

function fail(msg) {
  console.error(`[prepare-resources] ERROR: ${msg}`)
  process.exit(1)
}

function copy(src, dest) {
  if (!fs.existsSync(src)) fail(`Missing source: ${src}`)
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  fs.cpSync(src, dest, { recursive: true, dereference: true })
}

function run(command, args, cwd, { shell = false } = {}) {
  log(`$ ${command} ${args.join(' ')}  (cwd: ${cwd})`)
  const result = spawnSync(command, args, {
    cwd,
    stdio: 'inherit',
    shell,
    env: { ...process.env, npm_config_workspaces: 'false' },
  })
  if (result.status !== 0) {
    fail(`Command failed (${result.status}): ${command} ${args.join(' ')}`)
  }
}

// Resolve npm's JS entry point so it can be spawned by node directly. This
// avoids spawning npm.cmd through a shell, which breaks when paths contain
// spaces (e.g. "C:\Program Files\nodejs").
function resolveNpmCli() {
  const candidates = [
    process.env.npm_execpath,
    path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  ].filter(Boolean)
  return candidates.find(candidate => fs.existsSync(candidate))
}

function runNpm(args, cwd) {
  const npmCli = resolveNpmCli()
  if (npmCli && process.execPath) {
    run(process.execPath, [npmCli, ...args], cwd)
  } else {
    run('npm', args, cwd, { shell: process.platform === 'win32' })
  }
}

function prepareBackend() {
  log('Preparing backend resources...')

  const compiled = path.join(backendSrcDir, 'dist')
  if (!fs.existsSync(compiled)) {
    fail('Backend is not built. Run "npm run build" in backend first.')
  }

  fs.rmSync(backendDest, { recursive: true, force: true })
  fs.mkdirSync(backendDest, { recursive: true })

  // Compiled JS lives at dist/; flatten so main.js ends up at <backend>/src/main.js
  copy(path.join(compiled, 'src'), path.join(backendDest, 'src'))
  if (fs.existsSync(path.join(compiled, 'scripts'))) {
    copy(path.join(compiled, 'scripts'), path.join(backendDest, 'scripts'))
  }
  copy(path.join(backendSrcDir, 'prisma'), path.join(backendDest, 'prisma'))
  copy(path.join(backendSrcDir, 'package.json'), path.join(backendDest, 'package.json'))

  // Install a production-only dependency tree in isolation from the workspace.
  runNpm([
    'install',
    '--omit=dev',
    '--workspaces=false',
    '--no-package-lock',
    '--no-audit',
    '--no-fund',
    '--loglevel=error',
  ], backendDest)

  // Generate the Prisma client against the bundled schema/engines.
  const prismaCli = path.join(backendDest, 'node_modules', 'prisma', 'build', 'index.js')
  if (!fs.existsSync(prismaCli)) {
    fail('prisma CLI was not installed into the backend bundle (expected it in dependencies).')
  }
  run(process.execPath, [
    prismaCli,
    'generate',
    '--schema',
    path.join(backendDest, 'prisma', 'schema.prisma'),
  ], backendDest)

  log('Backend resources ready.')
}

function prepareFrontend() {
  log('Preparing frontend resources...')

  const standalone = path.join(frontendSrcDir, '.next', 'standalone')
  if (!fs.existsSync(standalone)) {
    fail('Frontend standalone output missing. Run "npm run build" in frontend first.')
  }

  // Monorepo tracing roots put the app under standalone/<app-name>/
  const standaloneApp = path.join(standalone, path.basename(frontendSrcDir))
  const serverSource = fs.existsSync(path.join(standaloneApp, 'server.js'))
    ? standaloneApp
    : standalone
  const standaloneModules = path.join(standalone, 'node_modules')

  if (!fs.existsSync(path.join(serverSource, 'server.js'))) {
    fail('Could not locate server.js in Next.js standalone output.')
  }
  if (!fs.existsSync(standaloneModules)) {
    fail('Next.js standalone node_modules missing. Check outputFileTracingRoot in next.config.js.')
  }

  fs.rmSync(frontendDest, { recursive: true, force: true })
  fs.mkdirSync(frontendDest, { recursive: true })

  copy(serverSource, frontendDest)
  copy(standaloneModules, path.join(frontendDest, 'node_modules'))
  copy(path.join(frontendSrcDir, 'public'), path.join(frontendDest, 'public'))

  const staticDir = path.join(frontendSrcDir, '.next', 'static')
  if (fs.existsSync(staticDir)) {
    copy(staticDir, path.join(frontendDest, '.next', 'static'))
  }

  log('Frontend resources ready.')
}

log(`Repository root: ${repoRoot}`)
prepareBackend()
prepareFrontend()
log('All runtime resources prepared.')
