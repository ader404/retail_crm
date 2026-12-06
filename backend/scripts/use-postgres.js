// Switches prisma/schema.prisma from MySQL to PostgreSQL for the hosted
// (Render + Neon) build. The desktop app and local development keep using
// MySQL: this only edits the copy of the repo inside the hosted build, so there
// is a single schema to maintain. Safe to run twice.
const fs = require('fs')
const path = require('path')

const url = process.env.DATABASE_URL || ''
if (!/^postgres(ql)?:\/\//.test(url)) {
  console.error('use-postgres: DATABASE_URL must be a postgresql:// URL (your Neon connection string).')
  process.exit(1)
}

// Guard against running this on a developer machine and committing the result.
if (process.env.RENDER !== 'true' && !process.argv.includes('--force')) {
  console.error('use-postgres: refusing to edit schema.prisma outside Render (pass --force to override).')
  process.exit(1)
}

const file = path.join(__dirname, '..', 'prisma', 'schema.prisma')
const source = fs.readFileSync(file, 'utf8')
const result = source.replace(/(datasource\s+db\s*\{[^}]*?provider\s*=\s*)"mysql"/, '$1"postgresql"')

if (result === source) {
  console.log('use-postgres: schema already uses postgresql')
} else {
  fs.writeFileSync(file, result)
  console.log('use-postgres: schema.prisma now uses postgresql')
}
