const REFRESH_SECONDS = 0.25

// The first successful snapshot is the baseline. Keep only IDs and the
// last start time across folds. A backfilled page or a reordered known
// entry must never override the reader's disclosure choice.
function applyHistory(state, history) {
  if (history.phase === 'error') {
    const { entries } = state.history
    state.history = entries.length ? { phase: 'partial', entries } : history
    return
  }
  const byId = new Map()
  for (const item of history.entries) byId.set(item.id, item)
  const last = state.latest
  const follow = state.auto && state.seenEntries !== undefined
  if (!state.seenEntries) state.seenEntries = new Set()

  // With no overlap only a strictly later timestamp proves arrival.
  const disjoint = last && !byId.has(last.id)
  let pastLast = !last
  for (const item of byId.values()) {
    if (item.id === last?.id) pastLast = true
    if (disjoint && Number.isFinite(last.started) && item.started > last.started) pastLast = true
    if (follow && pastLast && !state.seenEntries.has(item.id)) state.openEntries.add(item.id)
    state.seenEntries.add(item.id)
  }
  const entries = Array.from(byId.values())
  if (pastLast || history.phase !== 'partial') {
    // Permission prompts disappear once answered. Anchor reconciliation to
    // the last durable entry so a simultaneous reply still follows it.
    let index = entries.length - 1
    while (entries[index]?.kind === 'permission' || entries[index]?.kind === 'question') index--
    const tail = entries[index]
    state.latest = tail && { id: tail.id, started: tail.started }
  }
  state.history = { phase: history.phase, entries }
}

function createLive(ctx, invalidate, loadHistory) {
  const { Server } = ctx.services
  const active = new Map()
  let connected = true

  function toggleEntry(state, id) {
    if (!state.history?.entries.some(item => item.id === id)) return
    const open = !state.openEntries.has(id)
    if (open) state.openEntries.add(id)
    else state.openEntries.delete(id)
    if (state.history.entries.at(-1)?.id === id) state.auto = open
    invalidate()
  }

  function setAuto(state, enabled) {
    state.auto = enabled
    invalidate()
  }

  async function read(watch) {
    const { serverId, sessionId, state } = watch
    const current = () => active.get(sessionId) === watch && connected
    if (!current()) return
    watch.pending = false
    watch.reading = true
    async function get(path) {
      if (!current()) return null
      try {
        const response = await Server.RequestAsync('GET', path, undefined, { server: serverId })
        return response.ok && current() ? response.json ?? null : null
      } catch {
        return null
      }
    }
    let history
    try {
      history = await loadHistory(sessionId, get, current, watch.requests)
    } catch {
      history = { phase: 'error', entries: [] }
    }
    if (!current()) return
    applyHistory(state, history)
    watch.reading = false
    if (watch.pending) task.delay(REFRESH_SECONDS, () => read(watch))
    invalidate()
  }

  // A new watch supersedes both queued and in-flight work, even if the
  // same child is reopened before the old read finishes.
  function start(serverId, sessionId, state) {
    const watch = { serverId, sessionId, state, requests: {} }
    active.set(sessionId, watch)
    if (connected) task.spawn(() => read(watch))
    else applyHistory(state, { phase: 'error', entries: [] })
  }

  function open(serverId, sessionId, state) {
    state.expanded = true
    if (state.paused) state.restoreAnchor = true
    state.history = { phase: 'loading', entries: [] }
    start(serverId, sessionId, state)
    invalidate()
  }

  function close(sessionId) {
    const watch = active.get(sessionId)
    if (!watch) return
    active.delete(sessionId)
    watch.state.expanded = false
    delete watch.state.history
    invalidate()
  }

  // On route changes retain per-agent preferences, never the transcripts.
  function reset() {
    for (const { state } of active.values()) delete state.history
    active.clear()
  }

  function sessionOf(data) {
    return data?.sessionID ?? data?.form?.sessionID
  }

  // Events only signal that the normalized history may have changed.
  // One fixed window batches tokens without starving a continuous stream.
  function changed(event) {
    const watch = active.get(sessionOf(event.data) ?? sessionOf(event.data?.data))
    if (!watch || watch.serverId !== event.serverId || !connected) return
    if (event.type.startsWith('form.') || event.type.startsWith('permission.')) watch.requests = {}
    if (watch.pending) return
    watch.pending = true
    if (!watch.reading) task.delay(REFRESH_SECONDS, () => read(watch))
  }

  for (const prefix of ['session.', 'permission.', 'form.']) {
    Server.OnEvent(prefix, { allServers: true }).Connect(changed)
  }
  Server.Connected.Connect(up => {
    connected = up
    for (const { serverId, sessionId, state } of active.values()) start(serverId, sessionId, state)
    if (!up && active.size) invalidate()
  })

  return { open, close, reset, toggleEntry, setAuto }
}

module.exports = { createLive }
