const plugin = require('@opencode/plugin')
const { createMonitor } = require('./hierarchy')
const { createStatus } = require('./status')
const { createNavigation } = require('./navigation')
const { createPreferences } = require('./preferences')
const { loadHistory } = require('./history')
const { createLive } = require('./live')
const { render } = require('./view')

module.exports = plugin.defineWindow(ctx => {
  const { Sessions, Server, Layout } = ctx.services
  const changed = ctx.CreateSignal()
  const invalidate = () => changed.Fire()
  const familyFor = createPreferences()
  const status = createStatus(ctx, invalidate)
  const navigation = createNavigation(ctx, invalidate)
  const live = createLive(ctx, invalidate, loadHistory)
  let active = null
  let family
  let key
  let restore = false
  let reveal
  let queued = false
  let watching = new Set()

  const monitor = createMonitor(async (path, server) => {
    const response = await Server.RequestAsync('GET', path, undefined, { server })
    return response.ok ? response.json : null
  }, () => {
    const { rows } = monitor.state()
    status.watch(active, rows)
    const root = rows[0]?.parentID || active.id
    family = familyFor(active.serverId, root)
    key = active.serverId + ':' + root
    // Reveal ancestors before starting restored feeds. Keep the scroll
    // request for the next render, without scheduling reads during layout.
    const layout = navigation.model(active, rows, family.stateFor, status.counts)
    if (layout.scrollToIndex != null) reveal = layout.scrollToIndex
    reconcile()
    invalidate()
  })

  // Keep the disclosure preference when a branch is hidden, but stop
  // fetching and release its transcript until the branch is shown again.
  function reconcile() {
    const { rows } = monitor.state()
    const next = new Set()
    let hiddenBelow = Infinity
    for (const row of rows) {
      if (row.depth > hiddenBelow) continue
      const state = family.stateFor(row.id)
      hiddenBelow = state.childrenHidden ? row.depth : Infinity
      if (!state.expanded) continue
      next.add(row.id)
      if (!watching.has(row.id)) live.open(active.serverId, row.id, state)
    }
    for (const id of watching) {
      if (next.has(id)) continue
      const state = family.stateFor(id)
      const expanded = state.expanded
      live.close(id)
      state.expanded = expanded
    }
    watching = next
  }

  function select(route) {
    active = route
    family = undefined
    reveal = undefined
    restore = true
    live.reset()
    watching.clear()
    status.clear()
    monitor.select(null)
    navigation.model(null, [], null, status.counts)
    if (route) load(route)
  }

  function load(route, background = false) {
    const offline = Server.IsLive() ? null : Sessions.List({ server: route.serverId })
    task.spawn(() => {
      if (active === route) return monitor.select(route, offline, background)
    })
  }

  function refresh() {
    if (queued || !active) return
    queued = true
    task.delay(0.15, () => {
      queued = false
      if (active) load(active, true)
    })
  }
  for (const type of ['created', 'deleted', 'renamed', 'agent.selected', 'archived', 'unarchived']) {
    Server.OnEvent('session.' + type, { allServers: true }).Connect(event => {
      if (type === 'deleted' && event.data?.sessionID) familyFor.remove(event.serverId, event.data.sessionID)
      if (active && event.serverId === active.serverId) refresh()
    })
  }
  Server.Connected.Connect(up => { if (up) refresh() })
  Sessions.RoutedChanged.Connect(() => {
    select(null)
    invalidate()
  })

  function model(version) {
    const { phase, rows } = monitor.state()
    const visible = navigation.model(active, rows, family?.stateFor, status.counts)
    if (rows.length) {
      visible.scrollToIndex = reveal
      reveal = undefined
      if (restore && visible.scrollToIndex == null && family.sidebarId) {
        const index = visible.rows.findIndex(row => row.id === family.sidebarId)
        if (index >= 0) visible.scrollToIndex = index
      }
      restore = false
    }
    const route = active
    const saved = family
    return {
      ...visible, phase, version, key, family, total: rows.length, counts: status.counts(rows),
      status, live, invalidate, refresh,
      retry: (id, state) => {
        if (active === route) live.open(route.serverId, id, state)
      },
      toggle(row, state) {
        if (active !== route || family !== saved) return
        state.expanded = !state.expanded
        reconcile()
      },
      branch(row) {
        if (active !== route || family !== saved) return
        row.branch.onPress()
        reconcile()
      }
    }
  }

  ctx.AddPanel({
    id: 'monitor', title: 'Subagent Monitor', pane: 'side', launcher: true,
    description: 'Assignments in the current session family', width: 390,
    onClose: () => select(null),
    render(view, props) {
      const route = Sessions.Routed()
      if (route?.id !== active?.id || route?.serverId !== active?.serverId) select(route)
      const version = [changed.Version(), props.width, props.height, route?.serverId, route?.id].join(':')
      return view.Memo('monitor', version, () => render(view, props, model(version)))
    }
  })
  ctx.AddCommand({
    id: 'open', title: 'Subagent Monitor: Toggle panel', group: 'Subagent Monitor',
    run: () => Layout.TogglePanel('monitor')
  })
})
