const { test } = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')

function signal() {
  const handlers = []
  let version = 0
  return {
    Version: () => version,
    Connect(fn) { handlers.push(fn); return { Disconnect: () => handlers.splice(handlers.indexOf(fn), 1) } },
    Fire(data) { version++; handlers.forEach(fn => fn(data)) }
  }
}

function panelHost() {
  const pending = []
  global.task = { spawn: fn => pending.push(fn()), delay() {}, cancel() {} }
  const ui = new Proxy({}, { get: (_, name) => (first, second) => {
    const text = typeof first === 'string'
    const props = text ? second : first
    const children = name === 'virtualList'
      ? Array.from({ length: props.count }, (_, i) => props.renderRow(i))
      : Array.isArray(second) ? second : []
    return { name, props, text: text ? first : first?.text, children }
  } })
  const load = Module._load
  let init
  try {
    Module._load = (id, ...args) => {
      if (id === '@opencode/plugin') return { defineWindow: fn => fn }
      if (id === '@opencode/ui') return ui
      return load(id, ...args)
    }
    init = require('../plugin/init')
  } finally { Module._load = load }
  const sessions = [
    { id: 'a' }, { id: 'b' },
    { id: 'dev', parentID: 'a', title: 'Implement', time: { busy: 20 } },
    { id: 'test', parentID: 'dev', title: 'Verify' },
    { id: 'other', parentID: 'b', title: 'Separate' }
  ]
  const cache = id => {
    const session = sessions.find(s => s.id === id)
    return { ...session, serverId: 'local', parentId: session.parentID, status: 'waiting-permission' }
  }
  let route = cache('a')
  let panel
  let command
  const toggles = []
  const requests = []
  const tabs = []
  const RoutedChanged = signal()
  init({
    AddPanel: p => { panel = p }, AddCommand: c => { command = c }, CreateSignal: signal,
    services: {
      Layout: { TogglePanel: id => toggles.push(id) },
      Sessions: { Routed: () => route, Get: cache, RoutedChanged, Changed: signal() },
      Tabs: { Open: opts => { tabs.push(opts.sessionId); return true } },
      Server: {
        IsLive: () => true, OnEvent: signal, Connected: signal(),
        async RequestAsync(method, path, body, opts) {
          requests.push([method, path, opts.server])
          const parent = path.split('?parentID=')[1]
          const id = path.split('/')[3]
          const data = parent ? sessions.filter(s => s.parentID === parent)
            : path.includes('/message?') ? [{ type: 'user', id: 'm', text: 'Task for ' + id }]
              : /\/(permission|form)$/.test(path) ? [] : sessions.find(s => s.id === id)
          return { ok: true, json: { data, cursor: {} } }
        }
      }
    }
  })
  const view = { Handler: fn => fn, Memo: (key, version, fn) => fn() }
  const draw = () => {
    const nodes = []
    function visit(node) {
      if (!node) return
      nodes.push(node)
      node.children.forEach(visit)
    }
    visit(panel.render(view, { width: 320, height: 720 }))
    return nodes
  }
  return {
    requests, tabs, panel, command, toggles,
    select(id) { route = cache(id); RoutedChanged.Fire() },
    async settle() {
      draw()
      while (pending.length) await Promise.all(pending.splice(0))
    },
    labels: () => draw().map(n => n.text).filter(Boolean),
    press(label) {
      const button = draw().find(n => n.props?.label?.startsWith(label))
      assert.ok(button, 'Missing ' + label)
      button.props.onPress()
    }
  }
}

test('Subagent Viewer registers a sidebar panel and a matching toggle command', () => {
  const { panel, command, toggles } = panelHost()
  assert.equal(panel.title, 'Subagent Viewer')
  assert.equal(panel.id, 'viewer')
  assert.equal(command.group, panel.title)
  assert.equal(command.title, 'Subagent Viewer: Toggle panel')
  command.run()
  assert.deepEqual(toggles, [panel.id])
})

test('nested permission is counted once, and hidden cards keep their view across chat changes', async () => {
  const app = panelHost()
  await app.settle()
  assert.ok(app.labels().includes('1 working'))
  assert.ok(app.labels().includes('1 needs attention'))
  assert.ok(!app.requests.some(([, path]) => path.includes('/message')))
  app.press('Expand Verify')
  await app.settle()
  app.press('Expand Parent instructions')
  assert.ok(app.labels().includes('Task for test'))
  app.press('Hide 1 subagent')
  assert.ok(!app.labels().includes('Verify'))
  assert.ok(app.labels().includes('1 subagent · 0 working · 1 needs attention'))
  app.select('b')
  assert.ok(!app.labels().includes('Implement'))
  await app.settle()
  assert.ok(app.labels().includes('Separate'))
  app.select('test')
  await app.settle()
  assert.ok(app.labels().includes('Task for test'))
  assert.deepEqual(app.tabs, [])
  app.press('Open session for Implement')
  await app.settle()
  assert.deepEqual(app.tabs, ['dev'])
  assert.ok(app.requests.every(([method, , server]) => method === 'GET' && server === 'local'))
})
