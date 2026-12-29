const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createLive } = require('../plugin/live')

const agent = () => ({ auto: false, expanded: false, openEntries: new Set() })
const entry = (id, text = id, started = 1) => ({ id, text, started, kind: 'text', title: id })
const ready = (...entries) => ({ phase: entries.length ? 'ready' : 'empty', entries })
const ids = state => state.history.entries.map(item => item.id)

function fixture(t, loadHistory) {
  const subscriptions = []
  const timers = []
  const loads = []
  const pending = []
  const snapshots = new Map()
  const invalidate = t.mock.fn()
  const Server = {
    OnEvent(prefix, options) {
      assert.deepEqual(options, { allServers: true })
      return { Connect: fn => subscriptions.push({ prefix, fn }) }
    },
    Connected: { Connect: fn => { Server.connect = fn } },
    RequestAsync: t.mock.fn()
  }
  global.task = {
    spawn: fn => pending.push(fn()),
    delay(seconds, fn) {
      assert.ok(seconds > 0 && seconds <= 1)
      timers.push(fn)
    }
  }
  t.after(() => { delete global.task })
  const live = createLive({ services: { Server } }, invalidate, async (id, get, current, requests) => {
    loads.push(id)
    return loadHistory ? loadHistory(id, get, current, requests) : snapshots.get(id)
  })
  function emit(id, type = 'session.text.delta', serverId = 'local', data = { sessionID: id }) {
    for (const { prefix, fn } of subscriptions) {
      if (type.startsWith(prefix)) fn({ type, serverId, data })
    }
  }
  async function flush() {
    for (const fn of timers.splice(0)) pending.push(fn())
    await Promise.all(pending.splice(0))
  }
  return { live, Server, invalidate, emit, flush, timers, loads, snapshots }
}

test('only the newest disclosure changes Auto-expand and only future entries follow it', async t => {
  const { live, snapshots, emit, flush, loads } = fixture(t)
  const a = agent()
  const b = agent()
  snapshots.set('child', ready(entry('prompt'), entry('reply')))
  snapshots.set('other', ready(entry('reply')))
  live.open('local', 'child', a)
  live.open('local', 'other', b)
  assert.equal(a.expanded, true)
  assert.equal(a.history.phase, 'loading')
  await flush()
  assert.deepEqual([...a.openEntries], [])
  live.toggleEntry(a, 'prompt')
  assert.equal(a.auto, false)
  live.toggleEntry(a, 'reply')
  assert.equal(a.auto, true)
  for (const text of ['A', 'AB', 'ABC']) {
    snapshots.set('child', ready(entry('prompt'), entry('reply', text)))
    emit('child')
    await flush()
    assert.deepEqual(ids(a), ['prompt', 'reply'])
    assert.equal(a.history.entries[1].text, text)
  }
  const batch = [...a.history.entries, entry('read'), entry('edit')]
  snapshots.set('child', ready(...batch))
  emit('child', 'session.tool.called')
  await flush()
  live.toggleEntry(a, 'read')
  assert.equal(a.auto, true)
  live.setAuto(a, false)
  assert.deepEqual([...a.openEntries], ['prompt', 'reply', 'edit'])
  snapshots.set('child', ready(...batch, entry('report')))
  emit('child', 'session.text.ended')
  await flush()
  assert.equal(a.openEntries.has('report'), false)
  live.toggleEntry(a, 'report')
  assert.equal(a.auto, true)
  live.toggleEntry(a, 'report')
  assert.equal(a.auto, false)
  live.setAuto(a, true)
  assert.equal(a.openEntries.has('report'), false)
  assert.equal(b.auto, false)
  assert.equal(b.openEntries.size, 0)
  assert.equal(loads.filter(id => id === 'other').length, 1)
})

test('coalesces fragments received during opening or a refresh into one trailing read', async t => {
  const opening = Promise.withResolvers()
  const refreshing = Promise.withResolvers()
  const { live, emit, flush, timers, loads } = fixture(t, () => {
    if (loads.length === 1) return opening.promise
    if (loads.length === 2) return refreshing.promise
    return ready(entry('answer', 'done'))
  })
  const a = agent()
  live.open('local', 'child', a)
  for (let i = 0; i < 500; i++) emit('child')
  assert.equal(timers.length, 0)
  opening.resolve(ready(entry('answer', 'a')))
  await flush()
  assert.equal(timers.length, 1)
  const pending = flush()
  for (let i = 0; i < 500; i++) emit('child')
  assert.equal(timers.length, 0)
  refreshing.resolve(ready(entry('answer', 'b')))
  await pending
  assert.equal(timers.length, 1)
  for (let i = 0; i < 500; i++) emit('child')
  assert.equal(timers.length, 1)
  await flush()
  assert.equal(loads.length, 3)
  assert.equal(a.history.entries[0].text, 'done')
  assert.equal(timers.length, 0)
})

test('tool updates replace one stable entry, including failures and replayed events', async t => {
  const { live, snapshots, emit, flush } = fixture(t)
  const a = agent()
  const tool = { ...entry('cmd'), kind: 'tool' }
  snapshots.set('child', ready(tool))
  live.open('local', 'child', a)
  await flush()
  live.setAuto(a, true)
  for (const [type, text, ended] of [
    ['progress', 'reading', undefined], ['failed', 'failed', 7], ['progress', 'failed', 7]
  ]) {
    const updated = { ...tool, text, ended }
    snapshots.set('child', ready(updated))
    emit('child', 'session.tool.' + type)
    await flush()
    assert.deepEqual(a.history.entries, [updated])
    assert.equal(a.openEntries.size, 0)
  }
  snapshots.set('child', ready(...a.history.entries, { ...tool, id: 'retry', text: 'ok', ended: 10 }))
  emit('child', 'session.tool.success')
  await flush()
  assert.deepEqual([...a.openEntries], ['retry'])
})

test('folding forgets content, skips reads and catches up only the unseen tail on reopening', async t => {
  const { live, snapshots, emit, flush, loads } = fixture(t)
  const a = agent()
  snapshots.set('child', ready(entry('last')))
  live.open('local', 'child', a)
  await flush()
  live.toggleEntry(a, 'last')
  emit('child')
  live.close('child')
  assert.equal(a.expanded, false)
  assert.equal(a.history, undefined)
  emit('child')
  await flush()
  assert.equal(loads.length, 1)
  const earlier = Array.from({ length: 2000 }, (_, i) => entry('old' + i))
  snapshots.set('child', ready(...earlier, entry('last', 'extended'), entry('new'), entry('newer')))
  live.open('local', 'child', a)
  await flush()
  assert.equal(a.auto, true)
  assert.deepEqual([...a.openEntries], ['last', 'new', 'newer'])
  assert.equal(a.history.entries.length, 2003)
  live.toggleEntry(a, 'new')
  snapshots.set('child', ready(...earlier, entry('last'), entry('delayed'), entry('new'), entry('newer')))
  emit('child', 'session.inbox.delivered')
  await flush()
  assert.deepEqual([...a.openEntries], ['last', 'newer'])
})

test('invalidates delayed and in-flight work across routes, including the same id on another server', async t => {
  const old = Promise.withResolvers()
  const guards = []
  const { live, Server, invalidate, emit, flush, loads } = fixture(t, async (id, get, current) => {
    guards.push(current)
    return await get('/api/session/' + id + '/message')
  })
  Server.RequestAsync.mock.mockImplementation(async (method, path, body, options) => {
    if (options.server === 'local') return old.promise
    return { ok: true, json: ready(entry('remote')) }
  })
  const a = agent()
  const b = agent()
  live.open('local', 'child', a)
  live.reset()
  assert.equal(a.expanded, true)
  assert.equal(a.history, undefined)
  assert.equal(guards[0](), false)
  live.open('remote', 'child', b)
  old.resolve({ ok: true, json: ready(entry('stale')) })
  await flush()
  assert.equal(a.history, undefined)
  assert.deepEqual(ids(b), ['remote'])
  assert.deepEqual(Server.RequestAsync.mock.calls[1].arguments,
    ['GET', '/api/session/child/message', undefined, { server: 'remote' }])
  emit('child', 'session.text.delta', 'local')
  emit('unrelated', 'session.text.delta', 'remote')
  await flush()
  assert.equal(loads.length, 2)
  emit('child', 'session.text.delta', 'remote')
  live.reset()
  const count = invalidate.mock.callCount()
  await flush()
  assert.equal(loads.length, 2)
  assert.equal(invalidate.mock.callCount(), count)
})

test('reconnect supersedes an unfinished read, preserves disclosures and skips folded agents', async t => {
  const slow = Promise.withResolvers()
  const guards = []
  const { live, Server, snapshots, emit, flush, loads } = fixture(t, (id, get, current) => {
    guards.push(current)
    return loads.length === 3 ? slow.promise : snapshots.get(id)
  })
  const a = agent()
  snapshots.set('child', ready(entry('old')))
  snapshots.set('other', ready())
  live.open('local', 'child', a)
  live.open('local', 'other', agent())
  await flush()
  live.close('other')
  live.toggleEntry(a, 'old')
  emit('child')
  const before = flush()
  Server.connect(false)
  assert.equal(guards[2](), false)
  snapshots.set('child', ready(entry('old'), entry('missed')))
  Server.connect(true)
  await flush()
  slow.resolve(ready(entry('stale')))
  await before
  assert.deepEqual(loads, ['child', 'other', 'child', 'child'])
  assert.deepEqual(ids(a), ['old', 'missed'])
  assert.deepEqual([...a.openEntries], ['old', 'missed'])
})

test('the first successful read is a baseline, including an empty feed', async t => {
  const { live, emit, flush, snapshots } = fixture(t)
  const a = agent()
  const b = agent()
  snapshots.set('child', { phase: 'error', entries: [] })
  snapshots.set('other', ready())
  live.open('local', 'child', a)
  live.open('local', 'other', b)
  await flush()
  assert.equal(a.history.phase, 'error')
  assert.equal(b.history.phase, 'empty')
  for (const state of [a, b]) live.setAuto(state, true)
  snapshots.set('child', ready(entry('existing')))
  snapshots.set('other', ready(entry('new')))
  emit('child', 'permission.asked', 'local', { data: { sessionID: 'child' } })
  emit('other', 'form.created', 'local', { form: { sessionID: 'other' } })
  await flush()
  assert.deepEqual(ids(a), ['existing'])
  assert.deepEqual([...a.openEntries], [])
  assert.deepEqual([...b.openEntries], ['new'])
})

test('temporary failures and incomplete history cannot reopen earlier entries', async t => {
  const { live, emit, flush, snapshots } = fixture(t)
  const a = agent()
  snapshots.set('child', ready(entry('first'), entry('second')))
  live.open('local', 'child', a)
  await flush()
  live.setAuto(a, true)
  for (const history of [
    { phase: 'error', entries: [] },
    { phase: 'partial', entries: [entry('first')] },
    ready(entry('first'), entry('second'), entry('third')),
    ready(entry('third'), entry('first'), entry('second'))
  ]) {
    snapshots.set('child', history)
    emit('child')
    await flush()
    if (history.phase === 'error') {
      assert.equal(a.history.phase, 'partial')
      assert.deepEqual(ids(a), ['first', 'second'])
    }
  }
  assert.deepEqual([...a.openEntries], ['third'])
})

test('refresh recovers from transport and loader failures without losing the last good tail', async t => {
  const reads = []
  const { live, Server, emit, flush } = fixture(t, async (id, get) => {
    const response = await get('/api/session/' + id + '/message')
    reads.push(response)
    if (!response) throw Error('unavailable')
    return response
  })
  const a = agent()
  Server.RequestAsync.mock.mockImplementation(async () => ({ ok: false, json: { private: true } }))
  live.open('local', 'child', a)
  await flush()
  assert.equal(a.history.phase, 'error')
  Server.RequestAsync.mock.mockImplementation(async () => { throw Error('offline') })
  emit('child')
  await flush()
  assert.deepEqual(reads, [null, null])
  Server.RequestAsync.mock.mockImplementation(async () => ({ ok: true, json: ready(entry('ok')) }))
  emit('child')
  await flush()
  assert.deepEqual(ids(a), ['ok'])
})

test('a folded and re-opened feed never accepts an earlier read of the same session', async t => {
  const slow = Promise.withResolvers()
  const { live, flush, loads } = fixture(t, () => loads.length === 1 ? slow.promise : ready(entry('fresh')))
  const a = agent()
  live.open('local', 'child', a)
  live.close('child')
  live.open('local', 'child', a)
  slow.resolve(ready(entry('stale')))
  await flush()
  assert.deepEqual(ids(a), ['fresh'])
})

test('overlapping pages produce one row per ID and disjoint pages require a later timestamp', async t => {
  const { live, emit, flush, snapshots } = fixture(t)
  const a = agent()
  snapshots.set('child', ready(entry('one', 'one', 5), entry('one', 'updated', 5)))
  live.open('local', 'child', a)
  await flush()
  assert.deepEqual(ids(a), ['one'])
  assert.equal(a.history.entries[0].text, 'updated')
  live.setAuto(a, true)
  snapshots.set('child', { phase: 'partial', entries: [entry('earlier', 'old', 1)] })
  emit('child')
  await flush()
  snapshots.set('child', ready(entry('middle', 'old', 3), entry('new', 'new', 6)))
  emit('child')
  await flush()
  assert.deepEqual([...a.openEntries], ['new'])
})

test('opening while disconnected reports unavailable until reconnect', async t => {
  const { live, Server, flush, loads, snapshots } = fixture(t)
  const a = agent()
  Server.connect(false)
  live.open('local', 'child', a)
  await flush()
  assert.equal(a.history.phase, 'error')
  assert.deepEqual(loads, [])
  snapshots.set('child', ready(entry('ok')))
  Server.connect(true)
  await flush()
  assert.deepEqual(ids(a), ['ok'])
})

test('resolving a permission and appending a reply in the same read auto-expands only the new reply', async t => {
  const { live, emit, flush, snapshots } = fixture(t)
  const a = agent()
  const tool = { ...entry('request'), kind: 'tool' }
  const permission = { id: 'permission:p', kind: 'permission' }
  snapshots.set('child', ready(tool, permission))
  live.open('local', 'child', a)
  await flush()
  live.toggleEntry(a, permission.id)
  live.close('child')
  snapshots.set('child', ready(entry('early'), tool, entry('reply')))
  live.open('local', 'child', a)
  emit('child', 'permission.replied')
  await flush()
  assert.equal(a.auto, true)
  assert.ok(a.openEntries.has('reply'))
  assert.ok(!a.openEntries.has('early'))
})

test('pending forms and permissions load without an open tool and refresh on lifecycle events only', async t => {
  const { loadHistory } = require('../plugin/history')
  const { live, emit, flush, Server } = fixture(t, loadHistory)
  const state = agent()
  let pending = true
  const paths = []
  Server.RequestAsync.mock.mockImplementation(async (_, path) => {
    paths.push(path)
    let data = [{ type: 'user', id: 'm', text: 'Task' }]
    if (path.endsWith('/form')) data = pending ? [{
      id: 'f', sessionID: 'child', title: 'Choose', metadata: { info: 'private' },
      fields: [
        { type: 'string', title: 'Which day?', options: [{ label: 'Friday', value: 'private' }] },
        { type: 'string', hidden: true, title: 'private' },
        { type: 'string', when: [{}], title: 'private' }
      ]
    }, { id: 'other', sessionID: 'another', title: 'private' }] : []
    if (path.endsWith('/permission')) data = pending ? [{ id: 'p', sessionID: 'child', action: 'read' }] : []
    return { ok: true, json: { data, cursor: {} } }
  })
  live.open('local', 'child', state)
  await flush()
  assert.deepEqual(ids(state), ['m', 'permission:p', 'form:f'])
  assert.match(state.history.entries[2].text, /Which day\?[\s\S]*Friday/)
  assert.doesNotMatch(JSON.stringify(state.history), /private/)
  emit('child')
  await flush()
  assert.equal(paths.filter(path => path.endsWith('/form')).length, 1)
  pending = false
  emit('child', 'permission.replied')
  emit('child', 'form.replied')
  await flush()
  assert.deepEqual(ids(state), ['m'])
})

test('four open feeds reconcile permission replies across pages while a fifth stays folded', async t => {
  const { loadHistory } = require('../plugin/history')
  const { live, emit, flush, Server } = fixture(t, loadHistory)
  const cards = Array.from({ length: 5 }, agent)
  const reads = [0, 0, 0, 0, 0]
  let pending = true
  Server.RequestAsync.mock.mockImplementation(async (_, path) => {
    const id = path.split('/')[3]
    const tool = { type: 'tool', id: 'tool', name: 'read', state: {
      status: pending ? 'running' : 'completed', input: { path: 'example' }
    } }
    const content = [tool]
    if (!pending) content.push({ type: 'text', text: 'Ready' })
    let data = []
    const cursor = {}
    if (path.includes('/message?')) {
      reads[Number(id)]++
      if (path.endsWith('cursor=start')) data = [{ type: 'user', id: 'm', text: 'Review' }]
      else {
        cursor.next = 'start'
        data = [{ id: 'a', type: 'assistant', content }]
      }
    } else if (pending && path.endsWith('/permission')) {
      data = [{ id: 'p', sessionID: id, action: 'read' }]
    }
    return { ok: true, json: { data, cursor } }
  })
  cards.forEach((card, index) => live.open('local', String(index), card))
  await flush()
  cards.forEach(card => live.toggleEntry(card, 'permission:p'))
  live.close('4')
  reads.fill(0)
  pending = false
  for (let i = 0; i < cards.length; i++) {
    for (let n = 0; n < 500; n++) emit(String(i))
    emit(String(i), 'permission.replied')
  }
  await flush()
  for (const card of cards.slice(0, 4)) {
    assert.deepEqual(ids(card), ['m', 'a:0:tool', 'a:1'])
    assert.ok(card.openEntries.has('a:1'))
    assert.ok(!card.openEntries.has('m'))
  }
  assert.deepEqual(reads, [2, 2, 2, 2, 0])
})
