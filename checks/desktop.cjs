// Standalone, offline Desktop rendering with invented session metadata.
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const app = process.env.OPENCODE_DESKTOP || '/Applications/OpenCode.app/Contents/MacOS/OpenCode'
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'monitor-preview-'))
const plugins = path.join(root, 'plugins')
const launcher = path.join(plugins, 'show-monitor')
fs.mkdirSync(launcher, { recursive: true })
const monitor = path.join(plugins, 'opencode-desktop-subagent-viewer')
if (require.main === module) fs.symlinkSync(path.resolve(__dirname, '../plugin'), monitor, 'dir')
else fs.cpSync(path.resolve(__dirname, '../plugin'), monitor, { recursive: true })
fs.writeFileSync(path.join(launcher, 'plugin.toml'), `id = "show-monitor"
name = "Fixture preview"
version = "1.0.0"
contract = "1.22"
entry = "init.js"
`)

const now = Date.now()
const dir = '/tmp/monitor-example'
const projectID = '6c756d656e000000'
const id = n => 'ses_fx' + String(n).padStart(4, '0') + 'aaaaaaaaaaaaaaaaaa'
const rows = [
  ['Session expiry', 'build'],
  ['Plan session expiry', 'Architect', 1],
  ['Implement session expiry', 'Developer', 1],
  ['Check expiry edge cases', 'Test-reviewer', 3],
  ['Re-review architect proposal', 'Security-reviewer', 3],
  ['Verify the sign-in guide explains inactivity across multiple browser tabs', 'Documentation-reviewer', 5],
  ['Second review of boundary tests', 'Test-reviewer', 3],
  ['Other chat', 'build'],
  ['Unrelated assignment', 'Other', 8]
]
const sessions = rows.map(([title, agent, parent], i) => ({
  id: id(i + 1), projectID, title, agent, parentID: parent ? id(parent) : undefined,
  location: { directory: dir }, model: { id: 'demo', providerID: 'fixture' },
  time: { created: now - 600000 + i * 30000, updated: now - 10000 },
  cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }
}))
const fixture = {
  now, home: '/tmp', agents: ['build'], agent_list: [], files: [], commands: [], skills: [],
  models: [{ id: 'demo', provider: 'fixture', group: 'Local', name: 'Fixture', variants: [], limit: { context: 64000 } }],
  projects: [{ id: projectID, canonical: dir, vcs: 'git', time: { created: now - 700000, updated: now, active: now }, sandboxes: [] }],
  sessions, messages: {}, open: id(1), tabs: [id(1)], running: [], requests: [], status_events: [], reply: [], diffs: [], file_contents: {}
}
fs.writeFileSync(path.join(root, 'fixture.json'), JSON.stringify(fixture))
console.log('Offline preview directory:', root)

const env = {
  HOME: root, PATH: process.env.PATH, XDG_CONFIG_HOME: path.join(root, 'config'),
  XDG_DATA_HOME: path.join(root, 'data'), XDG_CACHE_HOME: path.join(root, 'cache'),
  XDG_STATE_HOME: path.join(root, 'state')
}
module.exports = { app, root, fixture, plugins, env, id, monitor }

for (const [width, theme] of [[320, 'dark'], [390, 'light']]) {
  fs.writeFileSync(path.join(launcher, 'init.js'), `const plugin = require('@opencode/plugin')
module.exports = plugin.defineWindow(ctx => {
  task.delay(0.25, () => {
    ctx.services.Layout.OpenPanel('opencode-desktop-subagent-viewer:viewer')
    task.delay(0.25, () => ctx.services.Layout.ResizeSide(${width}))
  })
})`)
  execFileSync(app, [
    '--fixture', path.join(root, 'fixture.json'), '--plugin-dir', plugins, '--scene', 'session',
    '--size', '1300x780', '--theme', theme, '--scale', '1', '--snap', theme + '.png',
    '--at', '2', '--settle', '--tree', theme + '.json'
  ], {
    cwd: root, timeout: 30000, env
  })
  const tree = JSON.parse(fs.readFileSync(path.join(root, theme + '.json'), 'utf8'))
  const labels = tree.elements.map(item => item.text).filter(Boolean)
  if (!labels.includes('Subagent Viewer') || !labels.includes('Implement session expiry')) {
    throw Error('Viewer contents missing from ' + theme + ' render')
  }
  console.log('Rendered', theme, 'with requested width', width)
}
