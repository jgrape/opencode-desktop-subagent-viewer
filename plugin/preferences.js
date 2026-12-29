function createFamily() {
  const cards = new Map()
  return {
    sidebarY: 0,
    sidebarId: null,
    stateFor(id) {
      if (!cards.has(id)) {
        cards.set(id, {
          expanded: false, childrenHidden: false, auto: false, openEntries: new Set()
        })
      }
      return cards.get(id)
    },
    remove(id) {
      cards.delete(id)
      if (this.sidebarId === id) this.sidebarId = null
    }
  }
}

function createPreferences() {
  const servers = new Map()
  function familyFor(serverId, rootId) {
    if (!servers.has(serverId)) servers.set(serverId, new Map())
    const families = servers.get(serverId)
    if (!families.has(rootId)) families.set(rootId, createFamily())
    return families.get(rootId)
  }

  // Only a confirmed deletion invalidates preferences. A partial list, hidden
  // branch or unloaded chat can omit sessions that are still present.
  familyFor.remove = (serverId, id) => {
    const families = servers.get(serverId)
    if (!families) return
    families.delete(id)
    for (const family of families.values()) family.remove(id)
    if (!families.size) servers.delete(serverId)
  }
  return familyFor
}

module.exports = { createPreferences }
