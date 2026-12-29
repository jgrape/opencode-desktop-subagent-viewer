const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createNavigation } = require('../plugin/navigation')

const root = { id: 'root', serverId: 'local' }
const rows = [
  ['build', 'root', 0],
  ['review', 'build', 1],
  ['check', 'review', 2, 'attention'],
  ['docs', 'build', 1, 'working'],
  ['plan', 'root', 0, 'working']
].map(([id, parentID, depth, status], created) =>
  ({ id, parentID, depth, status, created, agent: 'agent', title: 'Review ' + id }))

function counts(items) {
  return {
    total: items.length,
    working: items.filter(item => item.status === 'working').length,
    attention: items.filter(item => item.status === 'attention').length
  }
}

function fixture() {
  const states = new Map(rows.map(row => [row.id, { expanded: false, childrenHidden: false }]))
  const stateFor = id => states.get(id)
  const opened = []
  const host = {
    route: root, changes: 0, opened, stateFor,
    Sessions: {
      Routed: () => host.route,
      Get: (id, serverId) => ({ id, serverId })
    },
    Server: { IsLive: () => false },
    Tabs: { Open: spec => { opened.push(spec); return 'tab' } }
  }
  const navigation = createNavigation({ services: host }, () => host.changes++)
  host.render = (items = rows) => navigation.model(host.route, items, stateFor, counts)
  host.card = id => host.render().rows.find(row => row.id === id)
  return host
}

test('nested folds preserve activity and include all hidden work and attention', () => {
  const host = fixture()
  host.stateFor('review').expanded = true
  host.stateFor('check').expanded = true
  assert.equal(host.card('check').branch, null)
  const parent = host.card('build').branch
  assert.equal(parent.text, '3 subagents')
  assert.equal(parent.icon, 'minus')
  assert.match(parent.label, /Hide.*Review build/)
  host.card('review').branch.onPress()
  parent.onPress()
  const folded = host.render()
  assert.deepEqual(folded.rows.map(row => row.id), ['build', 'plan'])
  const summary = folded.rows[0].branch
  assert.equal(summary.text, '3 subagents · 1 working · 1 needs attention')
  assert.equal(summary.icon, 'plus')
  assert.match(summary.label, /Show.*Review build/)
  assert.deepEqual(counts(rows), { total: 5, working: 2, attention: 1 })
  const updated = rows.map(row => row.id === 'check' ? { ...row, status: 'working' } : row)
  assert.equal(host.render(updated).rows[0].branch.text, '3 subagents · 2 working')
  summary.onPress()
  assert.deepEqual(host.render().rows.map(row => row.id), ['build', 'review', 'docs', 'plan'])
  assert.equal(host.card('review').branch.text, '1 subagent · 0 working · 1 needs attention')
  host.card('review').branch.onPress()
  assert.equal(host.stateFor('review').expanded, true)
  assert.equal(host.stateFor('check').expanded, true)
  assert.deepEqual(host.opened, [])
  assert.equal(host.changes, 4)
})

test('a route reveals only its ancestors and scrolls once when the row arrives', () => {
  const host = fixture()
  host.stateFor('build').childrenHidden = true
  host.stateFor('review').childrenHidden = true
  host.route = { ...root, id: 'check', parentId: 'review' }
  assert.equal(host.render([]).scrollToIndex, undefined)
  assert.equal(host.render(rows.slice(0, 2)).scrollToIndex, undefined)
  const selected = host.render()
  assert.deepEqual(selected.rows.map(row => row.id), rows.map(row => row.id))
  assert.equal(selected.scrollToIndex, 2)
  assert.deepEqual(selected.rows.filter(row => row.selected).map(row => row.id), ['check'])
  assert.equal(host.stateFor('review').expanded, false)
  selected.rows[1].branch.onPress()
  host.route = { ...host.route }
  assert.equal(host.render([]).scrollToIndex, undefined)
  assert.equal(host.render().scrollToIndex, undefined)
  assert.equal(host.card('check'), undefined)

  host.route = { ...root, id: 'docs', parentId: 'build' }
  const sibling = host.render()
  assert.equal(sibling.scrollToIndex, 2)
  assert.equal(sibling.rows[2].id, 'docs')
  assert.equal(sibling.rows[2].selected, true)
  assert.equal(host.stateFor('review').childrenHidden, true)
  host.route = { ...root, id: 'build', parentId: 'root' }
  assert.equal(host.render().scrollToIndex, 0)
  host.route = root
  const back = host.render()
  assert.equal(back.rows.some(row => row.selected), false)
  assert.equal(back.scrollToIndex, undefined)
})

test('changing server or leaving the session resets navigation for the same id', () => {
  const host = fixture()
  const route = { ...root, id: 'plan', parentId: 'root' }
  host.route = route
  assert.equal(host.render().scrollToIndex, 4)
  host.route = { ...route, serverId: 'other' }
  assert.equal(host.render().scrollToIndex, 4)
  host.route = null
  assert.equal(host.render([]).scrollToIndex, undefined)
  host.route = route
  assert.equal(host.render().scrollToIndex, 4)
})

test('the labelled open button focuses the exact server and selection follows Desktop', async () => {
  const host = fixture()
  host.route = { ...root, serverId: 'other' }
  const open = host.card('review').open
  assert.equal(open.icon, 'arrow-up-right')
  assert.match(open.label, /Open.*Review review/)
  await open.onPress()
  assert.deepEqual(host.opened, [{ server: 'other', sessionId: 'review', focus: true }])
  assert.equal(host.card('review').selected, false)
  host.route = { ...host.route, id: 'review', parentId: 'build' }
  assert.equal(host.render().scrollToIndex, 1)
  assert.equal(host.card('review').selected, true)
})

test('missing sessions, host refusals and exceptions explain failure without exposing details', async () => {
  const host = fixture()
  const get = host.Sessions.Get
  host.Sessions.Get = () => null
  await host.card('check').open.onPress()
  assert.deepEqual(host.opened, [])
  assert.match(host.render().error, /no longer available/)
  assert.equal(host.changes, 1)
  host.Sessions.Get = get
  const open = host.Tabs.Open
  host.Tabs.Open = () => null
  await host.card('check').open.onPress()
  assert.match(host.render().error, /could not open/i)
  host.Tabs.Open = () => { throw Error('private data') }
  await host.card('check').open.onPress()
  assert.doesNotMatch(host.render().error, /private data/)
  assert.equal(host.render().rows.some(row => row.selected), false)
  host.Tabs.Open = open
  await host.card('check').open.onPress()
  assert.equal(host.render().error, null)
})

test('live sessions are checked on their own OpenCode server even outside the Desktop cache', async () => {
  const host = fixture()
  host.route = { ...root, serverId: 'remote' }
  host.Sessions.Get = () => null
  const requests = []
  let response = { ok: false, status: 404 }
  host.Server = {
    IsLive: () => true,
    RequestAsync: async (...args) => { requests.push(args); return response }
  }
  const destination = { ...rows[0], id: 'build/one?' }
  const open = host.render([destination]).rows[0].open
  await open.onPress()
  assert.deepEqual(requests, [['GET', '/api/session/build%2Fone%3F', undefined, { server: 'remote' }]])
  assert.match(host.render().error, /no longer available/)
  response = { ok: true, json: { data: { id: 'wrong' } } }
  await open.onPress()
  assert.deepEqual(host.opened, [])
  response = { ok: true, json: { data: destination } }
  await open.onPress()
  assert.deepEqual(host.opened, [{ server: 'remote', sessionId: destination.id, focus: true }])
})

test('a late lookup cannot override a newer click or a route change', async () => {
  const host = fixture()
  const earlier = Promise.withResolvers()
  const later = Promise.withResolvers()
  host.Server = {
    IsLive: () => true,
    RequestAsync: (_, path) => path.endsWith('check') ? earlier.promise : later.promise
  }
  const check = host.card('check').open.onPress()
  const docs = host.card('docs').open.onPress()
  earlier.resolve({ ok: true, json: { data: rows[2] } })
  await check
  assert.deepEqual(host.opened, [])
  host.route = { ...root, serverId: 'other' }
  later.resolve({ ok: true, json: { data: rows[3] } })
  await docs
  assert.deepEqual(host.opened, [])
  assert.equal(host.changes, 0)
})

test('a stale card cannot request a destination on the previous server', async () => {
  const host = fixture()
  let requests = 0
  host.Server = {
    IsLive: () => true,
    RequestAsync: async () => { requests++; return { ok: false, status: 404 } }
  }
  const stale = host.card('check')
  host.route = { ...root, serverId: 'other' }
  await stale.open.onPress()
  assert.equal(requests, 0)
  assert.deepEqual(host.opened, [])
  assert.equal(host.render().error, null)
})
