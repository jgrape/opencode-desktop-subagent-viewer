const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createStatus, statusMetadata } = require('../plugin/status')

const route = { id: 'root', serverId: 'local' }
const now = 1_800_000_000_000
const row = (id, time, outcome, parentID = 'root') => ({
  id, parentID, created: now - 900_000, ...statusMetadata({ time, outcome })
})

function signal() {
  const handlers = []
  return {
    Connect(fn) {
      handlers.push(fn)
      return { Disconnect: () => handlers.splice(handlers.indexOf(fn), 1) }
    },
    count: () => handlers.length,
    fire: data => handlers.forEach(fn => fn(data))
  }
}

function fixture(t, cache = {}) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now })
  const timers = new Set()
  global.task = {
    delay(seconds, fn) {
      const handle = setTimeout(() => {
        timers.delete(handle)
        fn()
      }, seconds * 1000)
      timers.add(handle)
      return handle
    },
    cancel(handle) {
      timers.delete(handle)
      clearTimeout(handle)
    }
  }
  t.after(() => { delete global.task })

  const events = new Map()
  const changed = signal()
  const connected = signal()
  const get = t.mock.fn((id, serverId) => cache[id] && { id, serverId, ...cache[id] })
  const invalidate = t.mock.fn()
  const services = {
    Sessions: { Get: get, Changed: changed },
    Server: {
      Connected: connected,
      OnEvent(prefix, options) {
        assert.ok(options.server)
        const stream = signal()
        stream.server = options.server
        events.set(prefix, stream)
        return stream
      }
    }
  }
  const status = createStatus({ services }, invalidate)
  function emit(type, data, serverId = 'local') {
    for (const [prefix, stream] of events) {
      if (type.startsWith(prefix)) stream.fire({ type, data, serverId })
    }
  }
  return { ...status, emit, get, changed, connected, invalidate, timers, events }
}

test('count each assignment once across collapsed branches, excluding inherited busy and waits', t => {
  const rows = [
    row('dev', { busy: now - 260_000, updated: now - 3000 }),
    row('test', { busy: now - 108_000 }, null, 'dev'),
    row('security', { busy: now - 76_000 }, null, 'dev'),
    row('arch', { busy: now - 490_000, idle: now - 300_000 }, 'succeeded'),
    row('question', { busy: now - 2000 }, null, 'arch')
  ]
  const s = fixture(t, {
    dev: { busy: true, status: 'waiting-permission' },
    test: { busy: true, status: 'waiting-permission' },
    security: { busy: true, status: 'busy' },
    arch: { busy: true, status: 'waiting-question' },
    question: { status: 'waiting-question' }
  })
  s.watch(route, rows)
  const labels = () => rows.map(r => s.forRow(r).label)
  assert.deepEqual(labels(), ['Working', 'Permission', 'Working', 'Completed', 'Input'])
  assert.deepEqual(s.counts([...rows, rows[1], route]), { working: 2, attention: 2 })
  assert.deepEqual(s.counts(rows.slice(1, 3)), { working: 1, attention: 1 })
  assert.equal(s.forRow(rows[0]).timing, 'Running 4m 20s · Last activity 3s ago')
  assert.equal(s.forRow(rows[3]).timing, 'Took 3m 10s · Last activity 5m ago')
  assert.deepEqual(s.get.mock.calls.map(c => c.arguments), rows.map(r => [r.id, 'local']))
  s.changed.fire({ id: 'test', serverId: 'local', status: 'busy' })
  s.changed.fire({ id: 'dev', serverId: 'local', status: 'busy' })
  assert.deepEqual(s.counts(rows), { working: 3, attention: 1 })
  assert.equal(s.invalidate.mock.callCount() > 0, true)
})

test('idle, unknown and prior outcomes require independent evidence', t => {
  const s = fixture(t, { idle: { status: 'idle' }, resumed: { status: 'busy' } })
  const rows = [
    row('idle'), row('missing'), row('done', { idle: now }, 'succeeded'),
    row('failed', { idle: now }, 'failed'), row('cancelled', { idle: now }, 'interrupted'),
    row('resumed', { busy: now - 60_000, idle: now - 70_000 }, 'failed')
  ]
  s.watch(route, rows)
  assert.deepEqual(rows.map(r => s.forRow(r).label),
    ['Idle', 'Unknown', 'Completed', 'Error', 'Cancelled', 'Working'])
  assert.deepEqual(s.counts(rows), { working: 1, attention: 1 })
  assert.equal(s.forRow(rows[5]).timing, 'Running 1m · Last activity 1m ago')
  assert.equal(s.forRow(rows[1]).timing, 'Duration unknown · Last activity unknown')
  for (const r of rows) {
    const { tone, icon, activity, activityIcon } = s.forRow(r)
    assert.ok(tone && icon && activity && activityIcon)
  }
})

test('execution boundaries survive duplicate events and stale hierarchy responses during a run', t => {
  const agent = row('dev', { busy: now - 60_000, idle: now - 5000 }, 'failed')
  const s = fixture(t)
  const send = (type, ms, data = {}) => s.emit('session.execution.' + type, {
    sessionID: 'dev', eventCreated: now + ms, executionEventID: type + ms, ...data
  })
  s.watch(route, [agent])
  const read = () => s.forRow(agent)
  send('started', 0)
  t.mock.timers.tick(1500)
  s.emit('session.text.started', { sessionID: 'dev' })
  send('started', 0)
  assert.equal(read().activity, 'Writing response…')
  assert.equal(read().activityIcon, 'speech-bubble')
  assert.equal(read().timing, 'Running 1s · Last activity just now')
  s.emit('session.retry.scheduled', { sessionID: 'dev', attempt: 1, at: now + 8000 })
  s.watch(route, [agent])
  assert.equal(read().label, 'Retrying')
  assert.deepEqual(s.counts([agent]), { working: 0, attention: 0 })
  t.mock.timers.tick(6500)
  s.emit('session.step.started', { sessionID: 'dev', started: now + 8000 })
  assert.equal(read().label, 'Working')
  assert.equal(read().timing, 'Running 8s · Last activity just now')
  send('interrupted', 8000, { reason: 'user' })
  s.emit('session.idle', { sessionID: 'dev' })
  assert.equal(read().label, 'Cancelled')
  t.mock.timers.tick(2000)
  send('started', 10_000)
  send('interrupted', 8000, { reason: 'user' })
  assert.equal(read().label, 'Working')
  t.mock.timers.tick(3000)
  send('failed', 13_000)
  assert.equal(read().label, 'Error')
  assert.deepEqual(s.counts([agent]), { working: 0, attention: 1 })
  t.mock.timers.tick(1000)
  send('started', 14_000)
  t.mock.timers.tick(2000)
  send('succeeded', 16_000)
  t.mock.timers.tick(4000)
  send('succeeded', 16_000)
  assert.equal(read().label, 'Completed')
  assert.equal(read().timing, 'Took 2s · Last activity 4s ago')
})

test('native-only transitions clear old results without inventing run boundaries', t => {
  const agent = row('dev', { busy: now - 60_000, idle: now - 5000 }, 'succeeded')
  const s = fixture(t, { dev: { status: 'idle' } })
  s.watch(route, [agent])
  const change = status => s.changed.fire({ id: 'dev', serverId: 'local', status })
  change('busy')
  assert.equal(s.forRow(agent).label, 'Working')
  assert.match(s.forRow(agent).timing, /^Duration unknown/)
  change('waiting-question')
  assert.equal(s.forRow(agent).label, 'Input')
  change('busy')
  change('idle')
  assert.equal(s.forRow(agent).label, 'Idle')
  s.emit('session.status', { sessionID: 'dev', status: { type: 'retry' } })
  assert.equal(s.forRow(agent).label, 'Retrying')
  s.emit('session.status', { sessionID: 'dev', status: { type: 'busy' } })
  assert.equal(s.forRow(agent).label, 'Working')
  s.emit('session.status', { sessionID: 'dev', status: { type: 'idle' } })
  assert.equal(s.forRow(agent).label, 'Idle')
})

test('a passive timer ages cards without polling sessions, and stops when cleared or empty', t => {
  const s = fixture(t)
  const agent = row('one', { busy: now - 4000 })
  s.watch(route, [])
  assert.deepEqual(s.counts([]), { working: 0, attention: 0 })
  assert.equal(s.timers.size, 0)
  s.watch(route, [agent])
  assert.equal(s.timers.size, 1)
  t.mock.timers.tick(1000)
  assert.ok(s.invalidate.mock.callCount())
  assert.equal(s.forRow(agent).timing, 'Running 5s · Last activity 5s ago')
  assert.equal(s.get.mock.callCount(), 1)
  s.watch(route, [agent])
  assert.equal(s.timers.size, 1)
  s.clear()
  const renders = s.invalidate.mock.callCount()
  t.mock.timers.tick(5000)
  s.emit('session.execution.started', { sessionID: 'one', eventCreated: Date.now() })
  s.changed.fire({ id: 'one', serverId: 'local', status: 'busy' })
  assert.equal(s.invalidate.mock.callCount(), renders)
  assert.equal(s.timers.size, 0)
})

test('disconnect, reconnect and server switches never reuse a stale live state', t => {
  const s = fixture(t)
  const agent = row('one', { busy: now - 4000 })
  s.watch(route, [agent])
  s.connected.fire(false)
  assert.equal(s.forRow(agent).label, 'Unknown')
  assert.deepEqual(s.counts([agent]), { working: 0, attention: 0 })
  s.connected.fire(true)
  const recovered = row('one', { busy: now - 4000, idle: now }, 'succeeded')
  s.watch(route, [recovered])
  assert.equal(s.forRow(recovered).label, 'Completed')
  s.watch({ id: 'root', serverId: 'peer' }, [row('one')])
  assert.equal(s.events.get('session.execution.').server, 'peer')
  s.emit('session.execution.started', { sessionID: 'one', eventCreated: now })
  s.changed.fire({ id: 'one', serverId: 'local', status: 'waiting-permission' })
  assert.equal(s.forRow(agent).label, 'Unknown')
  s.emit('session.execution.started', { sessionID: 'one', eventCreated: now }, 'peer')
  assert.equal(s.forRow(agent).label, 'Working')
  assert.deepEqual(s.get.mock.calls.at(-1).arguments, ['one', 'peer'])
})

test('a retrying descendant keeps the parent free of inherited working or attention counts', t => {
  const rows = [
    row('dev', { busy: now - 60_000, idle: now - 5000 }, 'succeeded'),
    row('child', { busy: now - 4000 }, null, 'dev')
  ]
  const s = fixture(t, { dev: { status: 'busy' }, child: { status: 'busy' } })
  s.watch(route, rows)
  s.emit('session.status', { sessionID: 'child', status: { type: 'retry' } })
  assert.deepEqual(s.counts(rows), { working: 0, attention: 0 })
  assert.equal(s.forRow(rows[0]).label, 'Completed')
  s.changed.fire({ id: 'child', serverId: 'local', status: 'busy', updated: now })
  assert.equal(s.forRow(rows[1]).label, 'Retrying')
})

test('current server execution wins over stale native errors, and idle never revives one', t => {
  const agent = row('dev', { busy: now - 5000, idle: now - 60_000 }, 'failed')
  const s = fixture(t, { dev: { status: 'error', updated: now - 60_000 } })
  s.watch(route, [agent])
  assert.equal(s.forRow(agent).label, 'Working')
  s.emit('session.idle', { sessionID: 'dev' })
  assert.equal(s.forRow(agent).label, 'Idle')
  s.watch(route, [agent])
  assert.equal(s.forRow(agent).label, 'Idle')
})

test('a refreshed hierarchy preserves a live run and picks up a new wait', t => {
  const agent = row('dev', { busy: now - 1000 })
  const cache = { dev: { status: 'busy' } }
  const s = fixture(t, cache)
  s.watch(route, [agent])
  s.emit('session.reasoning.started', { sessionID: 'dev' })
  cache.dev.status = 'waiting-permission'
  s.watch(route, [agent])
  assert.equal(s.forRow(agent).label, 'Permission')
  t.mock.timers.tick(1000)
  s.changed.fire({ id: 'dev', serverId: 'local', status: 'busy' })
  s.emit('session.text.started', { sessionID: 'dev' })
  t.mock.timers.tick(2000)
  const calls = s.invalidate.mock.callCount()
  s.emit('session.text.delta', { sessionID: 'dev', delta: 'fixture' })
  assert.equal(s.invalidate.mock.callCount(), calls)
  assert.equal(s.forRow(agent).timing, 'Running 4s · Last activity just now')
})

test('a terminal event gives idle a precise outcome even at the same timestamp', t => {
  const agent = row('dev', { busy: now - 10_000, idle: now })
  const s = fixture(t)
  s.watch(route, [agent])
  s.emit('session.execution.succeeded', { sessionID: 'dev', eventCreated: now })
  assert.equal(s.forRow(agent).label, 'Completed')
  assert.equal(s.forRow(agent).timing, 'Took 10s · Last activity just now')
})

test('request events distinguish two simultaneous waits of the same kind in a branch', t => {
  const rows = [row('dev', { busy: now - 60_000 }), row('test', { busy: now - 5000 }, null, 'dev')]
  const s = fixture(t, { dev: { status: 'waiting-permission' }, test: { status: 'waiting-permission' } })
  s.watch(route, rows)
  const ask = { sessionID: 'dev', id: 'perm1', eventCreated: now - 2000 }
  s.emit('permission.asked', ask)
  s.emit('permission.asked', ask)
  assert.deepEqual(s.counts(rows), { working: 0, attention: 2 })
  assert.equal(s.forRow(rows[0]).timing, 'Elapsed 1m · Last activity 2s ago')
  s.emit('permission.replied', { sessionID: 'dev', requestID: 'perm1' })
  assert.deepEqual(s.counts(rows), { working: 1, attention: 1 })
})

test('waiting for an answer can be observed before the host caches a child', t => {
  const s = fixture(t)
  const agent = row('child', { busy: now - 60_000 })
  s.watch(route, [agent])
  s.emit('form.created', { form: { sessionID: 'child', id: 'form1' }, eventCreated: now })
  assert.equal(s.forRow(agent).label, 'Input')
  s.emit('form.cancelled', { id: 'form1', sessionID: 'child' })
  assert.equal(s.forRow(agent).label, 'Working')
})

test('watching is scoped to the panel and carries no conversation fields into row metadata', t => {
  const s = fixture(t)
  const metadata = statusMetadata({
    time: { busy: now, viewed: now, created: now - 9000 }, metadata: { unrelated: true }
  })
  assert.deepEqual(metadata, { statusInfo: { start: now, end: 0, updated: 0, outcome: undefined } })
  assert.deepEqual(statusMetadata(metadata), metadata)
  s.watch(route, [{ id: 'one', ...metadata }])
  s.watch(route, [{ id: 'one', ...metadata }])
  assert.equal(s.events.get('session.text.delta').count(), 1)
  s.clear()
  for (const stream of s.events.values()) assert.equal(stream.count(), 0)
})

test('native status changes are activity, and a later hierarchy refresh cannot restore a stale result', t => {
  const agent = row('dev', { busy: now - 60_000, idle: now - 5000 }, 'failed')
  const s = fixture(t, { dev: { status: 'idle' } })
  s.watch(route, [agent])
  s.changed.fire({ id: 'dev', serverId: 'local', status: 'busy' })
  assert.equal(s.forRow(agent).timing, 'Duration unknown · Last activity just now')
  s.changed.fire({ id: 'dev', serverId: 'local', status: 'idle' })
  s.watch(route, [agent])
  assert.equal(s.forRow(agent).label, 'Idle')
})

test('tool failure is activity and only execution failure counts toward attention', t => {
  const agent = row('dev', { busy: now - 60_000 })
  const s = fixture(t)
  s.watch(route, [agent])
  s.emit('session.tool.failed', { sessionID: 'dev', error: 'fixture' })
  assert.equal(s.forRow(agent).activity, 'Tool failed')
  assert.deepEqual(s.counts([agent]), { working: 1, attention: 0 })
  s.emit('session.execution.interrupted', { sessionID: 'dev', reason: 'shutdown', eventCreated: now })
  assert.equal(s.forRow(agent).label, 'Unknown')
  assert.match(s.forRow(agent).timing, /^Duration unknown/)
})

test('a short native-only run between renders still clears the previous result', t => {
  const agent = row('dev', { busy: now - 60_000, idle: now - 5000 }, 'failed')
  const s = fixture(t)
  s.watch(route, [agent])
  s.changed.fire({ id: 'dev', serverId: 'local', status: 'busy' })
  s.changed.fire({ id: 'dev', serverId: 'local', status: 'idle' })
  assert.equal(s.forRow(agent).label, 'Idle')
})
