const test = require('node:test')
const assert = require('node:assert/strict')
const { loadHistory, messagesToEntries } = require('../plugin/history')

const user = (id, text) => ({ id, type: 'user', text })
const assistant = (id, ...content) => ({ id, type: 'assistant', content })
const text = text => ({ type: 'text', text })
const page = (data, next = null) => ({ data, cursor: { previous: null, next } })
const tool = (id, name, input, output, metadata) => ({
  type: 'tool', id, name, time: { created: 100, ran: 120, completed: 350 },
  state: { status: 'completed', input, content: [text(output)], metadata }
})

test('loads through the original instructions using opaque cursors, preserving ties and overlap', async () => {
  const followUp = user('msg_2', 'Check again')
  const pages = [
    page([assistant('msg_3', text('Done')), followUp], 'a/+?='),
    page([followUp, user('msg_1', 'Review this')])
  ]
  const paths = []
  const result = await loadHistory('ses_a/b', async path => {
    paths.push(path)
    if (!path.includes('/message?')) return { data: [] }
    return pages.shift()
  })
  assert.deepEqual(paths, [
    '/api/session/ses_a%2Fb/message?order=desc',
    '/api/session/ses_a%2Fb/message?cursor=a%2F%2B%3F%3D',
    '/api/session/ses_a%2Fb/permission', '/api/session/ses_a%2Fb/form'
  ])
  assert.equal(result.phase, 'ready')
  assert.deepEqual(result.entries.map(e => e.text), ['Review this', 'Check again', 'Done'])
  assert.deepEqual(result.entries.map(e => e.title), ['Parent instructions', 'Parent follow-up', 'Response'])
  assert.equal(result.entries[0].kind, 'instruction')
  assert.equal(result.entries[0].started, undefined)
  assert.equal(result.entries[0].ended, undefined)
})

test('distinguishes empty, failed and incomplete history and stops looping cursors', async () => {
  assert.deepEqual(await loadHistory('s', async () => page([])), { phase: 'empty', entries: [] })
  for (const get of [async () => null, async () => ({}), async () => { throw Error('private') }]) {
    assert.deepEqual(await loadHistory('s', get), { phase: 'error', entries: [] })
  }
  for (const next of [null, page([], 'again'), { data: [] }]) {
    const pages = [page([user('msg_2', 'Later')], 'again'), next]
    const result = await loadHistory('s', async () => pages.shift())
    assert.equal(result.phase, 'partial')
    assert.deepEqual(result.entries.map(e => e.title), ['Parent message'])
  }
})

test('stale requests stop fetching and discard their responses', async () => {
  let calls = 0
  let active = true
  const get = async () => {
    calls++
    active = false
    return page([user('msg_1', 'stale')], 'more')
  }
  for (let i = 0; i < 2; i++) {
    assert.deepEqual((await loadHistory('s', get, () => active)).entries, [])
  }
  assert.equal(calls, 1)
})

test('projects only visible content, suppressing hidden instructions and provider data', () => {
  const entries = messagesToEntries([
    { type: 'system', id: 'm1', text: 'private' },
    { type: 'synthetic', id: 'm2', text: 'private' },
    { type: 'skill', id: 'm3', text: 'private' },
    { type: 'compaction', id: 'm4', summary: 'private' },
    { ...user('m5', 'Look'), files: [{ name: 'file.txt', data: 'private', source: { uri: 'private' } }],
      skills: [{ text: 'private' }], metadata: { system: 'private' } },
    { ...assistant('m6',
      { type: 'reasoning', text: 'Visible progress', native: { secret: 'private' }, time: { created: 10, completed: 20 } },
      { type: 'reasoning', text: 'private', hidden: true },
      { type: 'reasoning', text: 'private', private: true },
      { type: 'unknown', text: 'private' },
      { ...text('private'), visible: false },
      text('Final report')
    ), native: { provider: 'private' }, finish: 'stop', time: { created: 9, completed: 30 } }
  ])
  assert.doesNotMatch(JSON.stringify(entries), /private/)
  assert.match(entries[0].text, /file.txt.*unavailable/i)
  assert.deepEqual(entries.map(e => e.kind), ['instruction', 'reasoning', 'text'])
  assert.deepEqual(entries.slice(1).map(e => [e.text, e.started, e.ended]), [
    ['Visible progress', 10, 20], ['Final report', 9, 30]
  ])
})

test('indexes content within its message, retaining distinct tool IDs and literal long output', () => {
  const long = '<img src="https://invalid">\n' + '  code <&>\n'.repeat(5000)
  const read = tool('call_A', 'read', { path: 'src/file.js', offset: 3 }, long, { truncated: true })
  const grep = tool('call_B', 'grep', { pattern: 'check' }, 'Found')
  const message = assistant('msg_10', read, grep, text('A'), text('B'))
  const entries = messagesToEntries([message])
  assert.equal(new Set(entries.map(e => e.id)).size, 4)
  assert.match(entries[0].id, /msg_10.*0.*call_A/)
  assert.match(entries[1].id, /msg_10.*1.*call_B/)
  assert.equal(entries[0].title, 'Read file.js')
  assert.equal(entries[1].title, 'Search for check')
  assert.deepEqual([entries[0].started, entries[0].ended], [120, 350])
  assert.ok(entries[0].text.includes(long))
  assert.match(entries[0].text, /src\/file.js/)
  assert.match(entries[0].text, /offset.*3/)
  assert.match(entries[0].text, /truncated/i)
  message.content[0].state = { status: 'running', input: { path: 'src/file.js' }, metadata: {} }
  assert.deepEqual(messagesToEntries([user('msg_1', 'Earlier'), message]).slice(1).map(e => e.id),
    entries.map(e => e.id))
})

test('keeps multiline inputs, tool results and supplied patches together without rendering arbitrary metadata', () => {
  const patch = '@@ -1 +1 @@\n- before\n+ after'
  const edit = tool('c', 'edit', { path: 'a/b.js', oldString: 'one\ntwo', newString: 'after' }, 'Edited', {
    files: [{ file: 'a/b.js', patch, more: true, internal: 'private' }], other: 'private'
  })
  const execute = tool('e', 'execute', { code: 'await tools.read({ path: "b" })' }, 'result', {
    toolCalls: [{ tool: 'read', input: { path: 'b' }, status: 'completed', metadata: { data: 'private' } }]
  })
  const [change, script] = messagesToEntries([assistant('msg_a', edit, execute)])
  assert.equal(change.kind, 'diff')
  assert.equal(change.title, 'Edit b.js')
  assert.ok(change.text.includes('one\ntwo'))
  assert.ok(change.text.includes(patch))
  assert.match(change.text, /Edited/)
  assert.match(change.text, /truncated/i)
  assert.match(script.text, /Read b/)
  assert.equal(script.kind, 'code')
  assert.doesNotMatch(JSON.stringify([change, script]), /private/)
})

test('shows questions, checklists and pending tools while omitting internal data and attachment URLs', () => {
  const question = tool('q', 'question', { questions: [{ question: 'Continue?' }] }, 'Yes')
  const todo = tool('t', 'todowrite', { todos: [{ content: 'Run tests', status: 'in_progress' }] }, '1 task')
  const running = { type: 'tool', name: 'shell', id: 's', state: {
    status: 'running', input: { command: 'node --test' }, data: 'private', metadata: { secret: 'private' }
  } }
  const file = tool('f', 'read', { path: 'cat.png' }, 'Image')
  file.state.content.push({ type: 'file', name: 'cat.png', uri: 'private' })
  const skill = tool('k', 'skill', { name: 'review' }, 'private')
  const entries = messagesToEntries([assistant('m', question, todo, running, file, skill)])
  assert.match(entries[0].text, /Continue\?[\s\S]+Yes/)
  assert.match(entries[1].text, /in progress.*Run tests/i)
  assert.equal(entries[2].ended, undefined)
  assert.match(entries[2].text, /running/i)
  assert.match(entries[3].text, /cat.png.*unavailable/)
  assert.doesNotMatch(JSON.stringify(entries), /private/)
})

test('marks failures, retries, incomplete output and interruptions without raw error bodies', () => {
  const error = { type: 'Failure', message: 'Timed out', response: { body: 'private' } }
  const shell = { type: 'shell', id: 's', command: 'exit 1', status: 'exited', exit: 1,
    output: { output: 'failed', truncated: true }, time: { created: 1, completed: 3 } }
  const failed = tool('c', 'shell', { command: 'check' }, 'stderr')
  failed.state = { ...failed.state, status: 'error', error }
  const entries = messagesToEntries([shell, {
    ...assistant('a', failed), retry: { attempt: 2, at: 4, error }
  }, { ...assistant('b'), error }, { type: 'idle', id: 'i', outcome: 'interrupted' },
  { ...assistant('c', text('unfinished')), finish: 'length' }])
  assert.match(entries[0].text, /exit 1[\s\S]+failed[\s\S]+truncated/i)
  assert.match(entries[0].title, /failed/i)
  assert.match(entries[1].text, /check[\s\S]+stderr[\s\S]+Timed out/)
  assert.equal(entries[1].kind, 'error')
  assert.match(entries[2].title, /Retry 2/)
  assert.equal(entries[2].started, 4)
  assert.equal(entries[3].text, 'Timed out')
  assert.match(entries[4].title, /Interrupted/)
  assert.match(entries[5].text, /truncated/i)
  assert.doesNotMatch(JSON.stringify(entries), /private/)
})

test('handles missing tool details and redacts sensitive arguments', () => {
  const other = tool('c', 'custom', { note: 'test', apiKey: 'private', nested: { password: 'private' } }, '')
  const entries = messagesToEntries([assistant('a', other, { type: 'tool', id: 'bad', state: null })])
  assert.match(entries[0].text, /note.*test/)
  assert.doesNotMatch(JSON.stringify(entries), /private/)
  assert.match(entries[1].text, /unavailable/i)
})

test('requests missing turn patches once, places changes before the follow-up, and skips saved patches', async () => {
  const write = tool('w', 'write', { path: 'a', content: 'first' }, 'Written')
  const change = assistant('msg_2', write, text('done'))
  change.snapshot = { files: ['a'] }
  const patch = { file: 'b', patch: '+ second' }
  const edited = assistant('msg_4', tool('e', 'edit', { path: 'b' }, 'Edited', { files: [patch] }))
  edited.snapshot = { files: ['b'] }
  const paths = []
  const result = await loadHistory('ses_1', async path => {
    paths.push(path)
    if (paths.length === 1) return page([edited, user('msg_3', 'Again'), change, user('msg_1', 'Start')])
    return { data: [{ file: 'a', patch: '+ first' }] }
  })
  assert.deepEqual(paths, ['/api/session/ses_1/message?order=desc', '/api/session/ses_1/diff?from=msg_1&context=3',
    '/api/session/ses_1/permission', '/api/session/ses_1/form'])
  assert.equal(result.phase, 'ready')
  assert.deepEqual(result.entries.map(e => e.kind), ['instruction', 'tool', 'text', 'diff', 'instruction', 'diff'])
  assert.match(result.entries[3].text, /\+ first/)
})

test('loads pending permissions only for this session and never exposes metadata or save rules', async () => {
  const running = assistant('msg_run', { type: 'tool', name: 'shell', id: 'c',
    state: { status: 'running', input: { command: 'check' } } })
  const paths = []
  const result = await loadHistory('ses_1', async path => {
    paths.push(path)
    if (paths.length === 1) return page([running])
    if (path.endsWith('/form')) return { data: [] }
    return { data: [
      { id: 'p', sessionID: 'ses_1', action: 'shell', message: 'Allow?', resources: ['check'],
        metadata: { info: 'private' }, save: ['private'] },
      { id: 'other', sessionID: 'ses_2', action: 'private' }
    ] }
  })
  assert.deepEqual(paths, ['/api/session/ses_1/message?order=desc', '/api/session/ses_1/permission',
    '/api/session/ses_1/form'])
  assert.equal(result.entries[1].kind, 'permission')
  assert.match(result.entries[1].text, /Allow\?/)
  assert.match(result.entries[1].text, /check/)
  assert.doesNotMatch(JSON.stringify(result), /private/)
})

test('a failed supplementary read preserves history and a stale one drops it', async () => {
  const data = page([{ ...assistant('a', text('saved')), snapshot: { files: ['a'] } }, user('u', 'Start')])
  const result = await loadHistory('s', async path => path.includes('/message') ? data : null)
  assert.equal(result.phase, 'partial')
  assert.equal(result.entries[0].title, 'Parent instructions')
  assert.match(result.entries.at(-1).text, /diff unavailable/i)
  let current = true
  const stale = await loadHistory('s', async path => {
    if (path.includes('/message')) return data
    current = false
    return { data: [{ file: 'a', patch: 'stale' }] }
  }, () => current)
  assert.deepEqual(stale.entries, [])
})

test('completed shell tools with an unsuccessful process exit still show failure', () => {
  const cmd = tool('cmd', 'shell', { command: 'check' }, 'stderr', { exit: 2 })
  const [entry] = messagesToEntries([assistant('a', cmd)])
  assert.equal(entry.kind, 'error')
  assert.match(entry.title, /failed/i)
  assert.match(entry.text, /Exit 2/)
})

test('drops hidden nested inputs, incomplete JSON and explicitly ignored text', () => {
  const streamed = { type: 'tool', name: 'custom', id: 's', state: { status: 'streaming', input: '{"secret":"private' } }
  const input = { fields: [{ hidden: true, default: 'private' }], details: { native: 'private' } }
  const entries = messagesToEntries([assistant('a', streamed, tool('custom', 'custom', input, 'ok'),
    { ...text('private'), ignored: true }, { type: 'reasoning', text: 'private', visibility: 'private' })])
  assert.doesNotMatch(JSON.stringify(entries), /private/)
  assert.match(entries[0].text, /Receiving input/)
})

test('invalid end times never produce negative durations', () => {
  const [entry] = messagesToEntries([{ ...assistant('a', text('Hi')), time: { created: 4, completed: 2 } }])
  assert.equal(entry.started, 4)
  assert.equal(entry.ended, undefined)
})

test('long histories cap concurrent diff requests and stop scheduling stale turns', async () => {
  const messages = []
  for (let i = 0; i < 60; i++) {
    messages.push(user('msg_u' + i, 'Review ' + i),
      { ...assistant('msg_a' + i, text('done')), snapshot: { files: ['file'] } })
  }
  let active = true
  let calls = 0
  const result = await loadHistory('s', async path => {
    if (path.includes('/message')) return page(messages.reverse())
    calls++
    await Promise.resolve()
    active = false
    return { data: [] }
  }, () => active)
  assert.equal(calls, 4)
  assert.deepEqual(result.entries, [])
})
