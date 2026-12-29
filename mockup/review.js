// All timestamps are seconds relative to the scenario's starting time.
function entry(title, text, icon = 'message', duration = 0) {
  return { title, text, icon, duration, open: false, streaming: false }
}

function agent(id, parent, type, title, status, elapsed, ago, entries, now = 0) {
  const started = now - elapsed
  const updated = now - ago
  entries.forEach((item, index) => {
    const fraction = entries.length === 1 ? 1 : index / (entries.length - 1)
    item.at = Math.round(started + (updated - started) * fraction) - item.duration
  })
  return {
    id, parent, type, title, status, started, updated, entries,
    expanded: false, childrenHidden: false, auto: false
  }
}

const patch = `  export function canRenew(session, now) {
-   return session.tokenValid
+   const age = now - session.lastActive
+   return session.tokenValid && age < TTL
  }`

function createReview() {
  const instruction = text => entry('Parent instructions', text, 'branch')
  const expiry = {
    title: 'Session expiry', step: 0, now: 0,
    prompt: 'Expire sessions after 30 minutes of inactivity. Make sure a second tab cannot renew an expired session. Ask for a security review and check the boundary tests.',
    answer: 'I’ve added an expiry check before token renewal. The developer is checking the change with two reviewers.',
    agents: [
      agent('architect', null, 'Architect', 'Plan session expiry', 'Idle', 490, 300, [
        instruction('Propose a shared inactivity policy for tabs in the same browser.'),
        entry('Read session.ts', 'Each tab sends the same session token to the server.', 'file', 0.3),
        entry('Proposal delivered', 'Check the last server-side activity before refreshing. Reject the session at exactly 30 minutes.')
      ]),
      agent('developer', null, 'Developer', 'Implement session expiry', 'Working', 260, 3, [
        instruction('Apply the shared inactivity policy. Ask the test and security reviewers to check it.'),
        entry('Read architecture.md', 'Use server time for all comparisons.', 'file', 0.4),
        entry('Edit session.ts', patch, 'diff', 1.4),
        entry('Delegated two reviews', 'Check the timeout boundary and check renewal from a second tab.', 'branch'),
        entry('Read refresh.ts', 'if (!canRenew(session, now)) return signOut()', 'file', 0.3)
      ]),
      agent('test', 'developer', 'Test-reviewer', 'Check expiry edge cases', 'Permission', 108, 31, [
        instruction('Check the exact 30-minute boundary, one millisecond before it and the second-tab case.'),
        entry('Read session.test.ts', 'Tests cover 29 and 31 minutes. The exact boundary is missing.', 'file', 0.2),
        entry('Edit session.test.ts', '+ expect(canRenew(session, lastActive + TTL)).toBe(false)', 'diff', 1.2),
        entry('Waiting to run tests', 'Permission requested for bun test session.test.ts', 'lock')
      ]),
      agent('security', 'developer', 'Security-reviewer', 'Re-review architect proposal', 'Working', 76, 2, [
        instruction('Review the revised proposal. Can an expired session be renewed by another browser tab? Trace the order of the checks.'),
        entry('Read architecture.md', 'After 30 minutes of inactivity all tabs must require a new sign-in.', 'file', 0.2),
        entry('Search for renewSession', 'src/auth/session.ts   42\nsrc/auth/refresh.ts   18', 'search', 1.4),
        entry('Read refresh.ts', 'const session = await loadSession(id)\nif (!canRenew(session, now)) return signOut()', 'file', 0.4),
        entry('Parent follow-up', 'Please also confirm what happens exactly at the timeout boundary.', 'branch'),
        entry('Inspect session.ts', patch, 'diff', 0.7),
        entry('Checking token renewal', 'The expiry check runs before renewal. I’m tracing the last-active timestamp across tabs.', 'message', 2.3)
      ])
    ]
  }
  const search = {
    title: 'Search results', now: 0,
    prompt: 'Review how keyboard navigation works when the search results list is empty.',
    answer: 'The accessibility review is complete. Focus stays on the search field when the last result disappears.',
    agents: [
      agent('access', null, 'UI-reviewer', 'Check keyboard focus when a search returns no matching results', 'Completed', 144, 12, [
        instruction('Check the empty results state using only the keyboard.'),
        entry('Read search.ts', 'The search input stays mounted while results update.', 'file', 0.3),
        entry('Review complete', 'Focus stays on the input. Escape clears the query and restores the results.')
      ])
    ]
  }
  return { expiry, search }
}

function family(chat, parent = null) {
  return chat.agents.filter(a => a.parent === parent)
}

function summary(agents) {
  return {
    total: agents.length,
    working: agents.filter(a => a.status === 'Working').length,
    attention: agents.filter(a => ['Permission', 'Input', 'Error'].includes(a.status)).length
  }
}

function toggleEntry(agent, item) {
  item.open = !item.open
  if (agent.entries.at(-1) === item) agent.auto = item.open
}

// Each click adds an event or extends the existing response in place.
const steps = [
  ['security', entry('Read token.ts', 'const active = now - session.lastActive < TTL', 'file', 0.3)],
  ['security', entry('Review changes', patch, 'diff', 1.1)],
  ['test', entry('Running boundary tests', 'bun test session.test.ts', 'terminal'), 'Working'],
  ['security', { ...entry('Response', 'The server checks the original timestamp'), streaming: true }],
  ['security', ' before updating the session.'],
  ['security', ' A second tab uses the same server-side session,'],
  ['security', ' so reopening it cannot bypass expiry.'],
  ['security', ' The strict comparison rejects renewal at exactly 30 minutes.', 'Completed'],
  ['test', entry('All 3 tests passed', '✓ 29m 59.999s allows renewal\n✓ 30m rejects renewal\n✓ Rejected in both tabs', 'terminal', 18), 'Completed'],
  ['docs', entry('Parent instructions', 'Check the shared session policy against the sign-in guide.', 'branch')],
  ['docs', entry('Read sign-in.md', 'Sign in again after thirty minutes of inactivity.', 'file', 0.3)],
  ['docs', entry('Guide verified', 'The guide matches the behaviour at the boundary.'), 'Completed'],
  ['developer', entry('Implementation complete', 'The expiry check is in place. Both reviewers and the documentation check passed.'), 'Completed']
]

function advance(chat) {
  if (chat.step >= steps.length || chat.step === undefined) return false
  const [id, payload, status = 'Working'] = steps[chat.step++]
  chat.now += 3
  let target = chat.agents.find(a => a.id === id)
  if (!target) {
    target = agent(id, null, 'Documentation-reviewer',
      'Verify the sign-in guide explains inactivity across multiple browser tabs',
      status, 0, 0, [], chat.now)
    chat.agents.push(target)
  }
  target.updated = chat.now
  target.status = status
  if (typeof payload === 'string') {
    const reply = target.entries.at(-1)
    reply.text += payload
    reply.duration = chat.now - reply.at
    reply.streaming = status === 'Working'
  } else {
    target.entries.push({ ...payload, at: chat.now - payload.duration, open: target.auto })
  }
  return true
}

if (typeof module !== 'undefined') module.exports = { createReview, advance, toggleEntry, summary, family, steps }
