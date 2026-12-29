const { statusMetadata } = require('./status')

// The server uses parentID and time.created. Desktop's cached sessions use
// parentId and created. Keep only the fields needed for assignment cards.
function metadata(s) {
  return {
    ...statusMetadata(s),
    id: s.id,
    parentID: s.parentID ?? s.parentId,
    created: s.time?.created ?? s.created ?? 0,
    title: s.title?.trim() || 'Untitled assignment',
    agent: s.agent?.trim() || 'Unknown agent'
  }
}

function rowsFor(root, sessions) {
  const groups = new Map()
  for (const session of sessions) {
    if (session.fork) continue
    const row = metadata(session)
    if (!groups.has(row.parentID)) groups.set(row.parentID, new Map())
    groups.get(row.parentID).set(row.id, row)
  }
  const rows = []
  const seen = new Set([root])
  function append(parent, depth) {
    const group = groups.get(parent)
    if (!group) return
    const siblings = Array.from(group.values())
    siblings.sort((a, b) => a.created - b.created || (a.id < b.id ? -1 : 1))
    for (const row of siblings) {
      if (seen.has(row.id)) continue
      seen.add(row.id)
      rows.push({ ...row, depth })
      append(row.id, depth + 1)
    }
  }
  append(root, 0)
  return rows
}

function result(rows, incomplete) {
  if (incomplete) return { phase: rows.length ? 'partial' : 'error', rows }
  return { phase: rows.length ? 'ready' : 'empty', rows }
}

function offlineFamily(route, sessions) {
  const byId = new Map()
  for (const session of sessions) {
    if (session.serverId === route.serverId) byId.set(session.id, session)
  }
  const seen = new Set()
  let root = route
  while (root.parentId) {
    if (seen.has(root.id)) return result([], true)
    seen.add(root.id)
    root = byId.get(root.parentId)
    if (!root) return result([], true)
  }
  return result(rowsFor(root.id, Array.from(byId.values())), false)
}

async function readFamily(route, get, current = () => true) {
  const request = path => get('/api/session' + path, route.serverId)
  let root = route.id
  let parent = route.parentId
  const ancestors = new Set([root])
  while (parent && current()) {
    if (ancestors.has(parent)) return result([], true)
    ancestors.add(parent)
    try {
      const response = await request('/' + encodeURIComponent(parent))
      if (response?.data?.id !== parent) return result([], true)
      root = parent
      parent = response.data.parentID
    } catch {
      return result([], true)
    }
  }

  // Scope reads to this family. Each distinct child may itself have unseen
  // descendants. A failed page must not prevent discovery in other branches.
  const queue = [root]
  const found = new Map()
  let incomplete = false
  async function children(id) {
    let path = '?parentID=' + encodeURIComponent(id)
    const cursors = new Set()
    while (current()) {
      const page = await request(path)
      if (!current()) return
      if (!Array.isArray(page?.data) || !page.cursor) throw Error('Invalid page')
      for (const child of page.data) {
        if (!child?.id) {
          incomplete = true
          continue
        }
        if (child.parentID !== id || child.fork || child.id === root) continue
        if (!found.has(child.id)) queue.push(child.id)
        found.set(child.id, metadata(child))
      }
      const next = page.cursor.next
      if (next == null) return
      if (!next || typeof next !== 'string' || cursors.has(next)) throw Error('Invalid cursor')
      cursors.add(next)
      path = '?cursor=' + encodeURIComponent(next)
    }
  }

  // Bound simultaneous requests on large fan-outs.
  for (let index = 0; index < queue.length && current();) {
    const batch = queue.slice(index, index + 4)
    index += batch.length
    await Promise.all(batch.map(async id => {
      try {
        await children(id)
      } catch {
        incomplete = true
      }
    }))
  }
  if (route.id !== root && !found.has(route.id)) incomplete = true
  return result(rowsFor(root, Array.from(found.values())), incomplete)
}

function createMonitor(get, notify) {
  let state = { phase: 'unselected', rows: [] }
  let generation = 0
  async function select(route, offlineSessions, background = false) {
    const ticket = ++generation
    const current = () => generation === ticket
    if (!route) {
      state = { phase: 'unselected', rows: [] }
      return
    }
    if (!background || !state.rows.length) state = { phase: 'loading', rows: [] }
    const next = offlineSessions
      ? offlineFamily(route, offlineSessions)
      : await readFamily(route, get, current)
    if (current()) {
      state = next
      notify()
    }
  }
  return { select, state: () => state }
}

module.exports = { createMonitor, readFamily, rowsFor }
