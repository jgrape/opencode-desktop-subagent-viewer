const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createPreferences } = require('../plugin/preferences')

function assertFolded(card) {
  assert.deepEqual(card, {
    expanded: false, childrenHidden: false, auto: false, openEntries: new Set()
  })
}

test('returning through any family member restores the sidebar and each reviewer', () => {
  const familyFor = createPreferences()
  const family = familyFor('local', 'chat')
  const first = family.stateFor('reviewer-1')
  Object.assign(first, {
    expanded: true, childrenHidden: true, auto: true,
    height: 240, following: false, anchorId: 'entry-2', scrollY: 87
  })
  first.openEntries.add('entry-1')
  family.sidebarId = 'reviewer-1'
  family.sidebarY = 115

  // A hidden child may be absent from a partial refresh.
  family.stateFor('reviewer-2').following = true
  familyFor('local', 'other').stateFor('reviewer-1').height = 120
  const restored = familyFor('local', 'chat')
  assert.equal(restored.sidebarId, 'reviewer-1')
  assert.equal(restored.sidebarY, 115)
  assert.deepEqual(restored.stateFor('reviewer-1'), {
    expanded: true, childrenHidden: true, auto: true, openEntries: new Set(['entry-1']),
    height: 240, following: false, anchorId: 'entry-2', scrollY: 87
  })
  assert.equal(restored.stateFor('reviewer-2').following, true)
  assertFolded(restored.stateFor('reviewer-3'))
})

test('a late callback only changes its original chat and server', () => {
  const familyFor = createPreferences()
  const original = familyFor('a', 'b:c')
  const other = familyFor('a', 'c')
  const remote = familyFor('a:b', 'c')
  const mirror = familyFor('a', 'b:c')
  const switched = familyFor('remote', 'b:c')
  original.sidebarY = 99
  original.stateFor('reviewer').openEntries.add('entry')
  assert.equal(mirror.sidebarY, 99)
  for (const family of [other, remote, switched]) {
    assert.equal(family.sidebarY, 0)
    assertFolded(family.stateFor('reviewer'))
  }
})

test('a fresh store starts with no sidebar position or card preferences', () => {
  const before = createPreferences()('local', 'chat')
  before.sidebarY = 50
  before.stateFor('child').expanded = true
  const after = createPreferences()('local', 'chat')
  assert.equal(after.sidebarY, 0)
  assertFolded(after.stateFor('child'))
})

test('confirmed deletion forgets only that session, even in an inactive family', () => {
  const familyFor = createPreferences()
  const family = familyFor('local', 'chat')
  const removed = family.stateFor('child')
  removed.expanded = true
  family.sidebarId = 'child'
  family.sidebarY = 100
  family.stateFor('sibling').auto = true
  const remote = familyFor('remote', 'chat')
  remote.stateFor('child').expanded = true

  familyFor.remove('local', 'child')
  familyFor.remove('local', 'child')
  removed.height = 500
  assertFolded(family.stateFor('child'))
  assert.equal(family.sidebarId, null)
  assert.equal(family.stateFor('sibling').auto, true)
  assert.equal(remote.stateFor('child').expanded, true)
})

test('deleting a root discards its entire family and tolerates late notifications', () => {
  const familyFor = createPreferences()
  const family = familyFor('local', 'chat')
  family.sidebarY = 90
  family.stateFor('child').expanded = true
  familyFor('remote', 'chat').sidebarY = 25
  familyFor.remove('local', 'chat')
  familyFor.remove('local', 'child')
  family.stateFor('child').auto = true
  const fresh = familyFor('local', 'chat')
  assert.equal(fresh.sidebarY, 0)
  assertFolded(fresh.stateFor('child'))
  assert.equal(familyFor('remote', 'chat').sidebarY, 25)
})
