// Preorder puts a whole branch in one range. Jump past each child subtree
// once, so even a chain of expanded cards takes linear work.
function subtreeEnds(rows) {
  const ends = []
  for (let i = rows.length - 1; i >= 0; i--) {
    let end = i + 1
    while (end < rows.length && rows[end].depth > rows[i].depth) end = ends[end]
    ends[i] = end
  }
  return ends
}

function branchButton(row, state, total, summary, invalidate) {
  const hidden = state.childrenHidden
  let text = total + (total === 1 ? ' subagent' : ' subagents')
  if (hidden) {
    text += ' · ' + summary.working + ' working'
    if (summary.attention) {
      text += ' · ' + summary.attention + (summary.attention === 1 ? ' needs' : ' need') + ' attention'
    }
  }
  return {
    text, icon: hidden ? 'plus' : 'minus', size: 'small', variant: 'ghost-muted',
    label: (hidden ? 'Show ' : 'Hide ') + text + ' under ' + row.title,
    onPress() {
      state.childrenHidden = !state.childrenHidden
      invalidate()
    }
  }
}

function sameRoute(a, b) {
  return a?.id === b?.id && a?.serverId === b?.serverId
}

// Desktop's cache need not contain every live descendant in the family.
async function checkSession({ Sessions, Server }, server, id) {
  const missing = 'This session is no longer available.'
  if (!Server.IsLive()) {
    const session = Sessions.Get(id, server)
    return session?.id === id && session.serverId === server ? null : missing
  }
  const path = '/api/session/' + encodeURIComponent(id)
  const response = await Server.RequestAsync('GET', path, undefined, { server })
  if (response.status === 404) return missing
  if (!response.ok || response.json?.data?.id !== id) return 'Could not verify this session. Try again.'
  return null
}

function createNavigation(ctx, invalidate) {
  let active = null
  let reveal = false
  let error = null
  let request = 0

  async function open(route, id) {
    const { Sessions, Tabs } = ctx.services
    if (!route || !id || !sameRoute(route, Sessions.Routed())) return
    const ticket = ++request
    const current = () => ticket === request && sameRoute(route, Sessions.Routed())
    const failed = 'OpenCode could not open this session. Try again.'
    let message
    try {
      message = await checkSession(ctx.services, route.serverId, id)
      if (!current()) return
      if (!message && !Tabs.Open({ server: route.serverId, sessionId: id, focus: true })) {
        message = failed
      }
    } catch {
      if (!current()) return
      message = failed
    }
    if (error !== message) {
      error = message
      invalidate()
    }
  }

  function model(route, rows, stateFor, counts) {
    if (!sameRoute(route, active)) {
      active = route
      reveal = true
      error = null
      request++
    }
    // Keep the reveal pending through loading or partial results. A live
    // update after that must respect any manual folds and scroll position.
    const target = reveal && route?.parentId ? rows.findIndex(row => row.id === route.id) : -1
    let scrollToIndex
    const ends = subtreeEnds(rows)
    const visible = []
    for (let i = 0; i < rows.length;) {
      const row = rows[i]
      const end = ends[i]
      const total = end - i - 1
      const state = total ? stateFor(row.id) : null
      if (i < target && target < end) state.childrenHidden = false
      if (i === target) {
        scrollToIndex = visible.length
        reveal = false
      }
      const selected = !!route?.parentId && row.id === route.id
      const hidden = state?.childrenHidden
      const summary = hidden ? counts(rows.slice(i + 1, end)) : null
      const branch = total ? branchButton(row, state, total, summary, invalidate) : null
      const button = {
        icon: 'arrow-up-right', size: 'small', label: 'Open session for ' + row.title,
        help: 'Open session', onPress: () => open(route, row.id)
      }
      visible.push({ ...row, branch, selected, open: button })
      i = hidden ? end : i + 1
    }
    return { rows: visible, scrollToIndex, error }
  }

  return { model }
}

module.exports = { createNavigation }
