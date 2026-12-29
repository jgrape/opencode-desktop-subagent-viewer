const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFamily, rowsFor, createMonitor } = require('../plugin/hierarchy')

const session = (id, parentID, created = 1) => ({
  id, parentID, time: { created }, title: 'Review ' + id, agent: 'reviewer'
})
const route = { id: 'one', serverId: 'local' }
const page = (data, next = null) => ({ data, cursor: { next } })
const empty = () => page([])
const ids = result => result.rows.map(row => [row.id, row.depth])

test('a selected grandchild resolves its entire family on its own server', async () => {
  const calls = []
  const data = {
    '/api/session/dev': { data: session('dev', 'one') },
    '/api/session/one': { data: session('one') },
    '/api/session?parentID=one': page([session('dev', 'one', 5), session('other', 'two')], 'a+/='),
    '/api/session?cursor=a%2B%2F%3D': page([
      session('dev', 'one', 5), session('arch', 'one'), session('two'),
      { ...session('fork', 'one'), fork: { sessionID: 'one' } }
    ]),
    '/api/session?parentID=dev': page([session('test', 'dev'), session('security', 'dev')])
  }
  const result = await readFamily({ id: 'test', parentId: 'dev', serverId: 'remote' }, async (path, server) => {
    assert.equal(server, 'remote')
    calls.push(path)
    return data[path] || empty()
  })
  assert.equal(result.phase, 'ready')
  assert.deepEqual(ids(result), [['arch', 0], ['dev', 0], ['security', 1], ['test', 1]])
  assert.equal(calls.filter(p => p === '/api/session?parentID=dev').length, 1)
  assert.equal(result.rows.filter(row => row.agent === 'reviewer').length, 4)
})

test('oldest first within each branch, even on a later page with over 50 children', async () => {
  const many = Array.from({ length: 50 }, (_, i) => session('r' + i, 'one', 51 - i))
  const result = await readFamily(route, async path => {
    if (path === '/api/session?parentID=one') return page(many, 'more')
    if (path === '/api/session?cursor=more') return page([session('first', 'one')])
    return empty()
  })
  assert.equal(result.phase, 'ready')
  assert.equal(result.rows.length, 51)
  assert.equal(result.rows[0].id, 'first')
  assert.equal(result.rows.at(-1).id, 'r0')
})

test('status changes cannot reorder cards or duplicate a resumed session', () => {
  const rows = [session('z', 'root'), session('a', 'root'), session('leaf', 'z')]
  const expected = [['a', 0], ['z', 0], ['leaf', 1]]
  assert.deepEqual(ids({ rows: rowsFor('root', rows) }), expected)
  rows.push({ ...rows[0], busy: true, title: 'Resumed' })
  assert.deepEqual(ids({ rows: rowsFor('root', rows) }), expected)
})

test('empty, unreadable and partially loaded families remain distinct', async () => {
  assert.equal((await readFamily(route, empty)).phase, 'empty')
  for (const invalid of [null, {}, { data: [] }, page([{ id: null }])]) {
    assert.equal((await readFamily(route, () => invalid)).phase, 'error')
  }
  const partial = await readFamily(route, async path => {
    if (path === '/api/session?parentID=one') return page([session('dev', 'one')], 'bad')
    if (path === '/api/session?cursor=bad') throw Error('unavailable')
    if (path === '/api/session?parentID=dev') return page([session('review', 'dev')])
    return empty()
  })
  assert.equal(partial.phase, 'partial')
  assert.deepEqual(ids(partial), [['dev', 0], ['review', 1]])
})

test('broken parent chains and looping cursors terminate safely', async () => {
  const child = { ...route, parentId: 'parent' }
  const cycle = () => ({ data: session('parent', 'one') })
  assert.equal((await readFamily(child, cycle)).phase, 'error')
  assert.equal((await readFamily(child, () => null)).phase, 'error')
  let calls = 0
  const loop = await readFamily(route, () => {
    if (++calls > 4) throw Error('unexpected extra request')
    return page([], 'again')
  })
  assert.equal(calls, 2)
  assert.equal(loop.phase, 'error')
})

test('switching servers with the same session ID discards a late page', async () => {
  const delayed = Promise.withResolvers()
  const requested = []
  const monitor = createMonitor((path, server) => {
    requested.push(server)
    return server === 'local' ? delayed.promise : empty()
  }, () => {})
  assert.equal(monitor.state().phase, 'unselected')
  const pending = monitor.select(route)
  assert.equal(monitor.state().phase, 'loading')
  await monitor.select({ ...route, serverId: 'other' })
  assert.equal(monitor.state().phase, 'empty')
  delayed.resolve(page([session('stale', 'one')], 'old'))
  await pending
  assert.deepEqual(requested, ['local', 'other'])
  assert.equal(monitor.state().phase, 'empty')
  await monitor.select(null)
  assert.equal(monitor.state().phase, 'unselected')
})

test('offline selection uses the right server and readable fallback metadata', async () => {
  const monitor = createMonitor(() => assert.fail('offline request'), () => {})
  const child = { id: 'dev', parentId: 'one', serverId: 'local', title: '  ' }
  await monitor.select(child, [route, child, { id: 'other', serverId: 'remote', parentId: 'one' }])
  assert.deepEqual(ids(monitor.state()), [['dev', 0]])
  assert.equal(monitor.state().rows[0].agent, 'Unknown agent')
  assert.equal(monitor.state().rows[0].title, 'Untitled assignment')
})

test('rapid chat switches and closing the panel invalidate pending loads', async () => {
  const delayed = Promise.withResolvers()
  const monitor = createMonitor(() => delayed.promise, () => {})
  const pending = monitor.select(route)
  await monitor.select({ id: 'two', serverId: 'local' }, [])
  await monitor.select(null)
  delayed.resolve(page([session('stale', 'one')]))
  await pending
  assert.deepEqual(monitor.state(), { phase: 'unselected', rows: [] })
})

test('a background reload keeps the current cards visible until the next snapshot arrives', async () => {
  const second = Promise.withResolvers()
  let calls = 0
  const monitor = createMonitor(path => {
    if (path !== '/api/session?parentID=one') return empty()
    if (++calls === 1) return page([session('first', 'one')])
    return second.promise
  }, () => {})
  await monitor.select(route)
  const refresh = monitor.select(route, null, true)
  assert.equal(monitor.state().phase, 'ready')
  second.resolve(page([session('first', 'one'), session('next', 'one')]))
  await refresh
  assert.equal(monitor.state().rows.length, 2)
})
