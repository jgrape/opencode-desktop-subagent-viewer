// Run the unmodified panel and its real controls against an in-memory server
// double. Desktop's offline mode supplies sessions but has no message endpoint.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { app, root, fixture, plugins, env, id, monitor } = require('./desktop.cjs')
assert.ok(!fs.lstatSync(monitor).isSymbolicLink())
const { now, sessions } = fixture
const ask = 'Check how the timeout behaves with two open tabs.'
const answer = 'Both tabs should show the same expiry warning.'
const messages = [
  { id: 'msg_fx0001aaaaaaaaaaaaaaaaaa', type: 'user', text: ask, time: { created: now - 85000 } },
  { id: 'msg_fx0002aaaaaaaaaaaaaaaaaa', type: 'assistant', agent: 'Architect', model: sessions[1].model,
    time: { created: now - 82000, completed: now - 75000 }, finish: 'stop',
    content: [
      { type: 'tool', id: 'call_1', name: 'read', time: { created: now - 80000, completed: now - 79000 },
        state: { status: 'completed', input: { path: 'expiry.ts' }, content: [{ type: 'text', text: 'const expiry = 600' }] } },
      { type: 'text', text: answer }
    ] }
]
fixture.messages[id(2)] = messages
fixture.messages[id(3)] = Array.from({ length: 28 }, (_, i) => ({
  ...messages[0], id: 'msg_line' + String(i).padStart(3, '0') + 'aaaaaaaaaaaaaaaaaa', text: 'Step ' + (i + 1)
}))
sessions[1].outcome = 'succeeded'
sessions[1].time.busy = now - 82000
sessions[1].time.idle = now - 75000
sessions[2].time.busy = now - 48000
sessions[3].outcome = 'failed'
sessions[3].time.idle = now - 12000
fs.writeFileSync(path.join(root, 'fixture.json'), JSON.stringify(fixture))

// Only the temporary copy substitutes the service at the plugin entry point.
const entry = path.join(monitor, 'init.js')
const source = fs.readFileSync(entry, 'utf8')
const boundary = "const plugin = require('@opencode/plugin')"
assert.ok(source.includes(boundary))
function useFixture(replay) {
  fs.writeFileSync(entry, source.replace(boundary, `
const host = require('@opencode/plugin')
const rows = ${JSON.stringify(sessions)}
const messages = ${JSON.stringify(fixture.messages)}
const plugin = { defineWindow: mount => host.defineWindow(ctx => {
  const { Sessions, Server, Layout, Tabs } = ctx.services
  const fake = {
    Connected: Server.Connected, IsLive: () => true,
    OnEvent: (type, options) => {
      if (type !== 'session.' || !${replay}) return Server.OnEvent(type, options)
      return { Connect(fn) {
        const sessionID = rows[1].id
        task.delay(1.65, () => {
          messages[sessionID].push({ id: 'm3', type: 'user', text: 'Also verify the fallback.' })
          fn({ type: 'session.inbox.delivered', data: { sessionID, inboxID: 'm3' }, serverId: 'local' })
        })
      } }
    },
    async RequestAsync(method, path) {
      if (method !== 'GET') throw Error('Read-only fixture')
      const id = path.split('/')[3]
      const parent = path.split('?parentID=')[1]
      const cursor = {}
      let data
      if (parent) data = rows.filter(row => row.parentID === parent)
      else if (path.endsWith('/permission') || path.endsWith('/form')) data = []
      else if (path.includes('/message?')) {
        const all = (messages[id] || []).slice().reverse()
        const start = Number(path.split('cursor=')[1] || 0)
        const end = start + (id === rows[1].id ? 1 : 10)
        if (all.length > end) cursor.next = String(end)
        data = all.slice(start, end)
      } else data = rows.find(row => row.id === id)
      return { ok: true, json: { data, cursor } }
    }
  }
  mount({
    CreateSignal: () => ctx.CreateSignal(), AddPanel: p => ctx.AddPanel(p),
    AddCommand: c => ctx.AddCommand(c), services: { Layout, Sessions, Tabs, Server: fake }
  })
}) }
`))
}
useFixture(false)

function run(name, events, at = 2.4) {
  fs.writeFileSync(path.join(root, 'events.json'), JSON.stringify({ events }))
  execFileSync(app, [
    '--fixture', path.join(root, 'fixture.json'), '--plugin-dir', plugins, '--scene', 'session',
    '--size', '1300x780', '--theme', 'light', '--scale', '1', '--snap', name + '.png',
    '--at', String(at), '--settle', '--tree', name + '.json', '--script', 'events.json'
  ], { cwd: root, timeout: 30000, env })
  const { elements } = JSON.parse(fs.readFileSync(path.join(root, name + '.json'), 'utf8'))
  console.log('Checked Desktop render', name)
  return elements
}
const click = (t, x, y) => ({ t, type: 'click', x, y })
const unfold = [click(0.9, 1010, 150)]
const first = run('activity', unfold)
assert.ok(first.some(e => e.text === 'Parent instructions'))
const labels = elements => elements.map(e => e.text).filter(Boolean)
for (const text of ['6', '1 working', '1 needs attention', 'Completed', 'Read expiry.ts', 'Response']) {
  assert.ok(labels(first).includes(text), text)
}
const expand = [...unfold, click(1.2, 1000, 335)]
const compare = run('compare', [
  ...expand, click(1.5, 1000, 277), click(1.9, 1261, 155), { t: 2.2, type: 'move', x: 500, y: 450 }
], 2.9)
for (const text of [ask, answer]) {
  const items = compare.filter(e => e.text === text)
  assert.ok(items.some(e => e.rect[0] < 900), 'missing native text ' + text)
  assert.ok(items.some(e => e.rect[0] > 900), 'missing monitor text ' + text)
}
const hidden = labels(run('branch', [click(0.9, 1100, 349)]))
assert.ok(hidden.includes('4 subagents · 0 working · 1 needs attention'))
assert.ok(hidden.includes('6') && !hidden.includes('Check expiry edge cases'))
const both = labels(run('both', [...unfold, click(1.2, 1030, 402)]))
assert.equal(both.filter(text => text === 'Activity').length, 2)

const long = [click(0.9, 1010, 258)]
const up = [...long, { t: 1.3, type: 'scroll', x: 1120, y: 550, dy: 320, dur: 0.3 }]
const paused = run('paused', up)
const jump = '↓ Jump to latest'
assert.ok(labels(paused).includes(jump))
const returned = run('returned', [...up, click(2, 1010, 258), click(2.5, 1010, 258)], 3.35)
assert.ok(labels(returned).includes(jump))
const firstLine = tree => tree.find(e => e.text === 'Parent instructions').rect[1]
assert.ok(Math.abs(firstLine(paused) - firstLine(returned)) <= 31)
const resumed = run('resumed', [...up, click(2, 1100, 711)], 2.8)
assert.ok(!labels(resumed).includes(jump))
const grip = paused.find(e => e.label === 'Resize activity')
const region = tree => tree.find(e => e.label === 'Activity' && e.role === 'region').rect
const resized = run('drag', [
  ...long, { t: 1.35, type: 'drag', key: grip.key, dx: 0, dy: -125, dur: 0.4 }
])
assert.ok(Math.abs(region(paused)[3] - region(resized)[3] - 125) < 2)
const keyboard = run('keyboard', [
  ...long, { t: 1.2, type: 'tap', key: grip.key }, { t: 1.55, type: 'key', name: 'ArrowUp' }
])
assert.equal(region(paused)[3] - region(keyboard)[3], 24)

useFixture(true)
const replay = labels(run('replay', expand, 3))
assert.ok(replay.includes('Also verify the fallback.') && replay.includes(answer))
console.log('Desktop interaction checks passed')
