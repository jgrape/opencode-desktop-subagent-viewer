// Build from a clean staging area. Neither archive should inherit extra files
// from a developer's checkout or a previous release.
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const pkg = require('../package.json')

const root = path.resolve(__dirname, '..')
const output = path.join(root, 'dist')
const id = 'opencode-subagent-monitor'
const zip = id + '-' + pkg.version + '.zip'
const metadata = ['package.json', 'README.md', 'LICENSE']
fs.mkdirSync(output, { recursive: true })
const stage = fs.mkdtempSync(path.join(output, '.pack-'))

function stageFile(file) {
  const source = path.join(root, file)
  assert.ok(fs.lstatSync(source).isFile(), 'Expected a regular file at ' + file)
  fs.copyFileSync(source, path.join(stage, file))
}

try {
  fs.mkdirSync(path.join(stage, 'plugin'))
  const files = [...pkg.files, ...metadata].sort()
  files.forEach(stageFile)

  const [pack] = JSON.parse(execFileSync('npm', [
    'pack', '--json', '--ignore-scripts', '--offline'
  ], { cwd: stage, encoding: 'utf8' }))
  assert.deepEqual(pack.files.map(file => file.path).sort(), files)
  assert.equal(pack.name, pkg.name)
  assert.equal(pack.version, pkg.version)

  fs.renameSync(path.join(stage, 'plugin'), path.join(stage, id))
  fs.copyFileSync(path.join(stage, 'LICENSE'), path.join(stage, id, 'LICENSE'))
  const entries = fs.readdirSync(path.join(stage, id)).sort().map(file => id + '/' + file)
  // ZIP uses local timestamps. Give identical inputs the same checksum
  // regardless of the build time, timezone or local file permissions.
  const timestamp = new Date('2000-01-01T00:00:00Z')
  for (const file of entries) {
    fs.chmodSync(path.join(stage, file), 0o644)
    fs.utimesSync(path.join(stage, file), timestamp, timestamp)
  }
  execFileSync('zip', ['-Xq', zip, ...entries], { cwd: stage, env: { ...process.env, TZ: 'UTC' } })
  const sums = [zip, pack.filename].map(name => {
    const bytes = fs.readFileSync(path.join(stage, name))
    const hash = createHash('sha256').update(bytes).digest('hex')
    return hash + '  ' + name
  })
  fs.writeFileSync(path.join(stage, 'SHA256SUMS'), sums.join('\n') + '\n')
  for (const name of [zip, pack.filename, 'SHA256SUMS']) {
    fs.renameSync(path.join(stage, name), path.join(output, name))
    console.log('dist/' + name)
  }
} finally {
  fs.rmSync(stage, { recursive: true, force: true })
}
