const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const root = path.resolve(__dirname, '..')
const manifest = fs.readFileSync(path.join(root, 'plugin/plugin.toml'), 'utf8')

test('the published package exposes only the Desktop GUI and matches its version', () => {
  const pkg = require('../package.json')
  assert.equal(pkg.name, 'opencode-desktop-subagent-viewer')
  assert.deepEqual(pkg.exports, { './gui-experimental': './plugin/plugin.toml' })
  assert.equal(pkg.version, manifest.match(/^version = "([^"]+)"$/m)[1])
  assert.equal(manifest.match(/^id = "([^"]+)"$/m)[1], pkg.name)
  assert.match(manifest, /^name = "Subagent Viewer"$/m)
  assert.deepEqual(Object.keys(pkg.dependencies || {}), [])
  assert.ok(!['preinstall', 'install', 'postinstall', 'prepare'].some(key => pkg.scripts[key]))
})

test('the README uses the published package for installation, updates and removal', () => {
  const pkg = require('../package.json')
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8')
  assert.ok(readme.includes('https://www.npmjs.com/package/' + pkg.name + ')'))
  for (const action of ['add', 'update', 'remove']) {
    assert.ok(readme.includes('opencode plugin ' + action + ' ' + pkg.name), action)
  }
  assert.ok(!readme.includes('@jgrape/' + pkg.name))
})

test('the package allowlist includes the manifest and every local module, with no extras', () => {
  const pkg = require('../package.json')
  const files = new Set(['plugin/plugin.toml'])
  function include(file) {
    if (files.has(file)) return
    assert.match(file, /^plugin\/[a-zA-Z0-9_-]+\.js$/)
    files.add(file)
    const source = fs.readFileSync(path.join(root, file), 'utf8')
    for (const [, name] of source.matchAll(/require\(['"]([^'"]+)['"]\)/g)) {
      if (name.startsWith('./')) include('plugin/' + name.slice(2) + '.js')
      else assert.ok(['@opencode/plugin', '@opencode/ui'].includes(name), name)
    }
  }
  include('plugin/' + manifest.match(/^entry = "([^"]+)"$/m)[1])
  assert.deepEqual([...pkg.files].sort(), [...files].sort())
})
