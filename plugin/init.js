const plugin = require('@opencode/plugin')
const { createMonitor } = require('./hierarchy')
const { render } = require('./view')

module.exports = plugin.defineWindow(ctx => {
  const { Sessions, Server, Layout } = ctx.services
  const changed = ctx.CreateSignal()
  const monitor = createMonitor(async (path, server) => {
    const response = await Server.RequestAsync('GET', path, undefined, { server })
    return response.ok ? response.json : null
  }, () => changed.Fire())

  let active = null
  let queued = false
  function select(route) {
    active = route
    const offline = route && !Server.IsLive() ? Sessions.List({ server: route.serverId }) : null
    task.spawn(() => monitor.select(route, offline))
  }

  function refresh() {
    if (queued || !active) return
    queued = true
    task.delay(0.15, () => {
      queued = false
      if (active) select(Sessions.Routed())
    })
  }
  for (const type of ['created', 'deleted', 'renamed', 'agent.selected', 'archived', 'unarchived']) {
    Server.OnEvent('session.' + type, { allServers: true }).Connect(event => {
      if (active && event.serverId === active.serverId) refresh()
    })
  }
  Server.Connected.Connect(refresh)
  Sessions.RoutedChanged.Connect(() => {
    select(null)
    changed.Fire()
  })

  ctx.AddPanel({
    id: 'monitor', title: 'Subagent Monitor', pane: 'side', launcher: true,
    description: 'Assignments in the current session family', width: 390,
    onClose: () => select(null),
    render(view, props) {
      const route = Sessions.Routed()
      if (route?.id !== active?.id || route?.serverId !== active?.serverId) select(route)
      const version = changed.Version() + ':' + props.width + ':' + (route?.id || '')
      return view.Memo('monitor', version, () => render(view, props, monitor.state(), version, refresh))
    }
  })
  ctx.AddCommand({
    id: 'open', title: 'Subagent Monitor: Toggle panel', group: 'Subagent Monitor',
    run: () => Layout.TogglePanel('monitor')
  })
})
