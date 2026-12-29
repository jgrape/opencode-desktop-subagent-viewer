const badges = {
  Working: ['status-info', 'waveform', 'Working on assignment'],
  Idle: ['text-weak', 'clock', 'No active run'],
  Completed: ['status-success', 'circle-check', 'Assignment completed'],
  Cancelled: ['text-weak', 'circle-ban-sign', 'Run interrupted'],
  Permission: ['status-warning', 'lock', 'Waiting for permission'],
  Input: ['status-warning', 'speech-bubble', 'Waiting for an answer'],
  Retrying: ['status-warning', 'refresh', 'Waiting to retry'],
  Error: ['status-danger', 'circle-exclamation', 'Run failed'],
  Unknown: ['text-weak', 'help', 'Activity unavailable']
}

const outcomes = new Map([
  ['succeeded', 'Completed'], ['failed', 'Error'], ['interrupted', 'Cancelled']
])

function time(value) {
  return Number.isFinite(value) && value > 0 ? value : 0
}

// Spread into hierarchy metadata on both passes. Keep only Session.Info execution
// evidence. Session creation and read receipts are not run boundaries.
function statusMetadata(session) {
  if (!session.time) return session.statusInfo ? { statusInfo: session.statusInfo } : {}
  const { busy, idle, updated } = session.time
  return { statusInfo: {
    start: time(busy), end: time(idle), updated: time(updated),
    outcome: outcomes.get(session.outcome)
  } }
}

function elapsed(ms) {
  const seconds = Math.floor(ms / 1000)
  const minutes = Math.floor(seconds / 60)
  if (minutes >= 60) return Math.floor(minutes / 60) + 'h ' + minutes % 60 + 'm'
  if (!minutes) return seconds + 's'
  return minutes + 'm' + (seconds % 60 ? ' ' + seconds % 60 + 's' : '')
}

function timing({ start, end, updated, label }) {
  const now = Date.now()
  let duration = 'Duration unknown'
  if (start && start <= now) {
    if (end >= start && end <= now) duration = 'Took ' + elapsed(end - start)
    else if (!end && label === 'Working') duration = 'Running ' + elapsed(now - start)
    else if (!end && ['Permission', 'Input', 'Retrying'].includes(label)) duration = 'Elapsed ' + elapsed(now - start)
  }
  let age = 'unknown'
  if (updated && updated <= now) age = now - updated < 1000 ? 'just now' : elapsed(now - updated) + ' ago'
  return duration + ' · Last activity ' + age
}

function nativeStatus(session) {
  return session?.status || (session?.busy ? 'busy' : undefined)
}

function snapshot(row, session, previous) {
  const { start = 0, end = 0, updated = 0, outcome } = row.statusInfo || {}
  const boundary = Math.max(start, end)
  const active = start > end
  const native = nativeStatus(session)
  const latest = Math.max(updated, boundary, time(session?.updated), previous?.updated || 0)

  // A hierarchy request may have started before the last execution event.
  // Refresh native waits independently, even within the same execution.
  if (previous && previous.boundary > boundary) return previous
  if (previous?.observed && previous.boundary === boundary) {
    return { ...previous, updated: latest, native: native === 'error' ? previous.native : native }
  }
  return {
    parentID: row.parentID, start, end: active ? 0 : end, boundary, updated: latest,
    run: active ? 'Working' : outcome || (end ? 'Idle' : 'Unknown'),
    native: active && native === 'error' ? undefined : native
  }
}

const live = new Set(['Working', 'Retrying', 'Permission', 'Input'])

// Desktop 2.6.6 session.rs uses subtree_running and session_peer.rs checks
// descendant requests too. Resolve native signals from leaves up, keeping
// independently evidenced parent runs even when a child owns the badge.
function resolveNative(states) {
  const inherited = new Map()
  for (const [id, state] of Array.from(states).reverse()) {
    const children = inherited.get(id) || new Set()
    const requests = new Set(state.requests?.values())
    const own = children.has(state.native) ? undefined : state.native
    const previous = state.label
    state.label = state.run
    if (own === 'waiting-permission' || requests.has('waiting-permission')) state.label = 'Permission'
    else if (own === 'waiting-question' || requests.has('waiting-question')) state.label = 'Input'
    else if (own === 'busy' && state.run !== 'Retrying') state.label = 'Working'
    else if (own === 'error') state.label = 'Error'
    else if (own === 'idle' && state.run === 'Unknown') state.label = 'Idle'
    if (state.nativeAt && own && state.label !== previous && state.label !== state.run) {
      state.updated = Math.max(state.updated, state.nativeAt)
      state.observed = true
    }
    state.nativeAt = 0
    if (live.has(state.label) && !live.has(state.run) && state.run !== 'Unknown') {
      state.start = state.end = 0
      state.run = 'Unknown'
      state.observed = true
    }
    if (!states.has(state.parentID)) continue
    const parent = inherited.get(state.parentID) || new Set()
    if (state.native?.startsWith('waiting-')) parent.add(state.native)
    for (const request of requests) parent.add(request)
    if (live.has(state.label)) parent.add('busy')
    for (const signal of children) parent.add(signal)
    inherited.set(state.parentID, parent)
  }
}

// Keep fixed descriptions only, never prompts, tool inputs or streamed text.
const activities = new Map([
  ['session.step.started', ['Starting next step', 'task']],
  ['session.reasoning.started', ['Reasoning…', 'brain']],
  ['session.text.started', ['Writing response…', 'speech-bubble']],
  ['session.tool.input.started', ['Preparing tool call', 'code']],
  ['session.tool.called', ['Running tool', 'terminal']],
  ['session.tool.success', ['Tool finished', 'check']],
  ['session.tool.failed', ['Tool failed', 'warning']]
])

function execution(state, type, data) {
  // Desktop forwards the server's envelope timestamp as eventCreated for
  // execution events. Never substitute receipt time for a missing boundary.
  const at = time(data.eventCreated)
  const outcome = outcomes.get(type.slice('session.execution.'.length))
  if (!outcome && type !== 'session.execution.started') return false
  if (at && at < state.boundary) return false
  if (data.executionEventID && data.executionEventID === state.eventID) return false
  if (at && !outcome && state.start === at) return false
  if (at && outcome && state.end === at && state.run === outcome) return false
  state.requests = undefined
  state.eventID = data.executionEventID
  state.boundary = at || state.boundary
  state.updated = Math.max(state.updated, at || Date.now())
  state.native = undefined
  state.activity = undefined
  if (!outcome) {
    state.start = at
    state.end = 0
    state.run = 'Working'
  } else {
    if (state.end && state.end !== at) state.start = 0
    // Server shutdown is resumable and does not produce a terminal summary.
    state.end = data.reason === 'shutdown' ? 0 : at
    state.run = data.reason === 'shutdown' ? 'Unknown' : outcome
  }
  return true
}

// The native waiting badge cannot distinguish simultaneous requests on
// parent and child. Track only outstanding ids and their kind for this run.
function request(state, type, data) {
  const id = data.form?.id || data.requestID || data.id
  if (!id) return false
  if (type === 'permission.asked' || type === 'form.created') {
    const at = time(data.eventCreated)
    if (at && at < state.boundary) return false
    if (!state.requests) state.requests = new Map()
    if (state.requests.has(id)) return false
    state.requests.set(id, type === 'form.created' ? 'waiting-question' : 'waiting-permission')
    state.updated = Math.max(state.updated, at || Date.now())
  } else {
    if (!state.requests?.delete(id)) return false
    state.native = undefined
    state.updated = Date.now()
  }
  return true
}

function progress(state, type, data) {
  if (type.startsWith('permission.') || type.startsWith('form.')) return request(state, type, data)
  if (type.startsWith('session.execution.')) return execution(state, type, data)
  const status = type === 'session.status' ? data.status?.type : undefined
  const activity = activities.get(type)
  let run
  if (type === 'session.idle' || status === 'idle') {
    // The idle notification often follows an outcome. It adds no evidence.
    if (state.end || ['Error', 'Cancelled', 'Completed'].includes(state.run)) return false
    state.requests = undefined
    run = 'Idle'
  } else if (type === 'session.retry.scheduled' || status === 'retry') run = 'Retrying'
  else if (status === 'busy' || activity) run = 'Working'
  else return false

  if (run === state.run && state.activity === activity) return false
  if (state.end || state.run === 'Idle') state.start = state.end = 0
  state.run = run
  state.activity = activity
  state.native = undefined
  state.updated = Math.max(state.updated, time(data.started) || Date.now())
  return true
}

function createStatus(ctx, invalidate) {
  const { Sessions, Server } = ctx.services
  let states = new Map()
  let server
  let timer
  let dirty = false
  let disconnected = false
  const connections = []

  function clear() {
    for (const connection of connections) connection.Disconnect()
    connections.length = 0
    states.clear()
    server = undefined
    if (timer) task.cancel(timer)
    timer = undefined
  }

  function tick() {
    timer = task.delay(1, () => {
      timer = undefined
      invalidate()
      if (states.size && !timer) tick()
    })
  }

  function watch(route, rows) {
    if (disconnected || !rows.length) return clear()
    if (server !== route.serverId) clear()
    const previous = states
    states = new Map()
    server = route.serverId
    for (const row of rows) {
      states.set(row.id, snapshot(row, Sessions.Get(row.id, server), previous.get(row.id)))
    }
    dirty = true
    if (!connections.length) {
      connections.push(Sessions.Changed.Connect(nativeChanged))
      for (const prefix of prefixes) {
        connections.push(Server.OnEvent(prefix, { server }).Connect(receive))
      }
      tick()
    }
  }

  function changed() {
    dirty = true
    invalidate()
  }

  // Batch native changes in one bottom-up pass for the next render.
  function resolve() {
    if (!dirty) return
    resolveNative(states)
    dirty = false
  }

  function nativeChanged(session) {
    const state = states.get(session.id)
    if (!state || session.serverId !== server) return
    const native = nativeStatus(session)
    const updated = time(session.updated)
    if (state.native === native && updated <= state.updated) return
    if (state.native !== native) {
      // Preserve a whole run that starts and stops in one host event batch.
      if (state.nativeAt) resolve()
      state.nativeAt = Date.now()
    }
    if (native === 'idle' && live.has(state.run)) {
      state.requests = undefined
      state.observed = true
      state.updated = Math.max(state.updated, state.nativeAt || 0)
      state.run = 'Idle'
      state.activity = undefined
    }
    state.native = native
    state.updated = Math.max(state.updated, updated)
    changed()
  }

  Server.Connected.Connect(connected => {
    disconnected = !connected
    if (disconnected && states.size) {
      clear()
      invalidate()
    }
    // The monitor reloads the family and calls watch again on reconnect.
  })

  function receive({ type, data, serverId }) {
    if (serverId !== server) return
    const state = states.get(data?.sessionID || data?.form?.sessionID)
    if (!state) return
    if (type.endsWith('.delta')) {
      // The one-second clock will redraw streaming ages without a render per token.
      state.updated = Date.now()
    } else if (progress(state, type, data)) {
      state.observed = true
      changed()
    }
  }

  const prefixes = [
    'permission.asked', 'permission.replied', 'form.created', 'form.replied', 'form.cancelled',
    'session.execution.', 'session.idle', 'session.status', 'session.retry.scheduled',
    'session.text.delta', 'session.reasoning.delta', ...activities.keys()
  ]

  function forRow(row) {
    resolve()
    const state = states.get(row.id) || { label: 'Unknown' }
    const { label } = state
    const [tone, icon, description] = badges[label]
    const [activity, activityIcon] = label === 'Working' && state.activity ? state.activity : [description, icon]
    return { label, tone, icon, activity, activityIcon, timing: timing(state) }
  }

  function counts(rows) {
    resolve()
    let working = 0
    let attention = 0
    // Include folded descendants. Retry backoff needs no input and does not
    // count as working until execution continues, matching the mockup.
    for (const id of new Set(rows.map(row => row.id))) {
      const label = states.get(id)?.label
      if (label === 'Working') working++
      if (label === 'Permission' || label === 'Input' || label === 'Error') attention++
    }
    return { working, attention }
  }

  return { watch, clear, forRow, counts }
}

module.exports = { createStatus, statusMetadata }
