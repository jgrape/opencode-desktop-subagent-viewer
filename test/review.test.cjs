const test = require('node:test')
const assert = require('node:assert/strict')
const { createReview, advance, toggleEntry, summary, family, steps } = require('../mockup/review.js')

test('each chat has independent counts, including hidden descendants', () => {
  const { expiry, search } = createReview()
  assert.deepEqual(summary(expiry.agents), { total: 4, working: 2, attention: 1 })
  const dev = expiry.agents[1]
  assert.deepEqual(family(expiry, dev.id).map(a => a.type), ['Test-reviewer', 'Security-reviewer'])
  dev.childrenHidden = true
  assert.deepEqual(summary(expiry.agents), { total: 4, working: 2, attention: 1 })
  assert.equal(summary(search.agents).total, 1)
})

test('expansion follows the newest entry until disabled, per feed', () => {
  const chat = createReview().expiry
  const reviewer = chat.agents.find(a => a.id === 'security')
  toggleEntry(reviewer, reviewer.entries.at(-1))
  assert.equal(reviewer.auto, true)
  toggleEntry(reviewer, reviewer.entries[0])
  toggleEntry(reviewer, reviewer.entries[0])
  assert.equal(reviewer.auto, true)
  const length = reviewer.entries.length
  advance(chat)
  assert.equal(reviewer.entries.length, length + 1)
  assert.equal(reviewer.entries.at(-1).open, true)
  toggleEntry(reviewer, reviewer.entries.at(-1))
  assert.equal(reviewer.auto, false)
  assert.equal(reviewer.entries.at(-2).open, true)
  advance(chat)
  assert.equal(reviewer.entries.at(-1).open, false)
  assert.equal(chat.agents[1].auto, false)
})

test('stream fragments change one entry in place, even after it was folded', () => {
  const chat = createReview().expiry
  const agent = chat.agents.find(a => a.id === 'security')
  while (!agent.entries.at(-1).streaming && chat.step < steps.length) advance(chat)
  const reply = agent.entries.at(-1)
  assert.equal(reply.streaming, true)
  const before = reply.text
  advance(chat)
  assert.equal(agent.entries.at(-1), reply)
  assert.ok(reply.text.startsWith(before) && reply.text.length > before.length)
  assert.equal(reply.open, false)
})

test('scenario completes, a new agent starts folded, and restart restores the baseline', () => {
  const chat = createReview().expiry
  chat.agents[0].expanded = true
  for (const step of steps) advance(chat)
  assert.deepEqual(summary(chat.agents), { total: 5, working: 0, attention: 0 })
  assert.equal(chat.agents.at(-1).expanded, false)
  assert.equal(chat.agents.find(a => a.id === 'security').status, 'Completed')
  assert.equal(advance(chat), false)
  const fresh = createReview().expiry
  assert.equal(fresh.step, 0)
  assert.equal(fresh.agents.length, 4)
  assert.ok(fresh.agents.every(a => !a.expanded && !a.auto))
})
