// OpenCode 2.6.6 Session.Message.Info, oldest first. All display strings are
// literal text for ui.text. Never pass whole messages, native data or events on.
const unavailable = 'Details unavailable'
const string = value => typeof value === 'string' ? value : ''
const list = value => Array.isArray(value) ? value : []
const visible = item => item && !item.hidden && !item.private && !item.ignored && item.visible !== false &&
  item.visibility !== 'private' && item.visibility !== 'hidden'

function entry(id, kind, title, text, time) {
  const started = Number.isFinite(time?.created) ? time.created : undefined
  const ended = Number.isFinite(time?.completed) && (started == null || time.completed >= started)
    ? time.completed : undefined
  const label = title.trim().replace(/\s+/g, ' ')
  const short = label.length > 72 ? Array.from(label.slice(0, 144)).slice(0, 71).join('') + '…' : label
  return { id, kind, title: short, text: text || unavailable, started, ended }
}

function attachment(file) {
  return (string(file.name) || string(file.mime) || 'Attachment') + ' (preview unavailable)'
}

function toolTitle(name, input) {
  const file = string(input?.path).split(/[\\/]/).pop()
  switch (name) {
    case 'read': return 'Read ' + file
    case 'write': return 'Write ' + file
    case 'edit': return 'Edit ' + file
    case 'patch': return 'Apply patch'
    case 'grep':
    case 'glob':
    case 'websearch': return 'Search for ' + (string(input?.pattern) || string(input?.query))
    case 'shell': return 'Run ' + string(input?.command)
    case 'execute': return 'Run code'
    case 'question': return 'Question'
    case 'todowrite': return 'Checklist'
    case 'subagent': return string(input?.description) || 'Delegate task'
    default: return string(name) || 'Tool'
  }
}

function redact(key, value) {
  if (value && typeof value === 'object' && !visible(value)) return '[hidden]'
  return /password|secret|token|authorization|api[-_]?key|cookie|^env$|^system$|^native$/i.test(key)
    ? '[redacted]' : value
}

function toolInput(name, input) {
  // Streaming arguments are incomplete JSON and may contain sensitive fields.
  if (!visible(input) || typeof input !== 'object') return ''
  if (name === 'todowrite' && Array.isArray(input.todos)) {
    return input.todos.filter(visible).map(todo =>
      '[' + string(todo.status).replace('_', ' ') + '] ' + string(todo.content)
    ).join('\n') || 'Empty checklist'
  }
  return Object.keys(input).map(key => {
    const value = redact(key, input[key])
    return key + ': ' + (typeof value === 'string' ? value : JSON.stringify(value, redact, 2))
  }).join('\n')
}

function patchText(file) {
  return [string(file.file), string(file.patch) || 'Diff unavailable', file.more && 'Diff truncated']
    .filter(Boolean).join('\n')
}

function shellFailure(metadata) {
  if (metadata?.interrupted || metadata?.killed) return 'Interrupted'
  if (metadata?.timeout) return 'Timed out'
  if (string(metadata?.signal)) return metadata.signal
  if (Number.isFinite(metadata?.exit) && metadata.exit !== 0) return 'Exit ' + metadata.exit
}

function toolEntry(id, part) {
  const { name, time } = part
  const { input, status, content, metadata, error } = part.state || {}
  const title = toolTitle(name, visible(input) ? input : null)
  const body = [toolInput(name, input)]
  if (name === 'execute') {
    for (const call of list(metadata?.toolCalls).filter(visible)) {
      const args = visible(call.input) ? call.input : null
      body.push(toolTitle(call.tool, args) + ' (' + string(call.status) + ')', toolInput(call.tool, args))
    }
  }
  const files = list(metadata?.files).filter(visible)
  for (const file of files) body.push(patchText(file))
  if (name === 'skill') {
    body.push('Skill instructions omitted')
  } else {
    for (const item of list(content).filter(visible)) {
      if (item.type === 'text') body.push(string(item.text))
      if (item.type === 'file') body.push(attachment(item))
    }
  }
  const failure = name === 'shell' && shellFailure(metadata)
  const failed = status === 'error' || metadata?.error === true || failure
  if (failed) body.push(string(error?.message) || failure || 'Tool failed')
  else if (status === 'running') body.push('Running')
  else if (status === 'streaming') body.push('Receiving input')
  else if (!list(content).length) body.push('Output unavailable')
  if (metadata?.truncated) body.push('Output truncated')
  let kind = 'tool'
  if (name === 'shell' || name === 'execute') kind = 'code'
  if (files.length || name === 'patch') kind = 'diff'
  return entry(id, failed ? 'error' : kind, failed ? 'Failed · ' + title : title,
    body.filter(Boolean).join('\n\n'), { created: time?.ran ?? time?.created, completed: time?.completed })
}

function shellEntry(message) {
  const { command, status, exit, output } = message
  const failed = status === 'timeout' || status === 'killed' || (exit != null && exit !== 0)
  const body = [string(command), string(output?.output), exit != null ? 'Exit ' + exit : string(status)]
  if (!output && status !== 'running') body.push('Output unavailable')
  if (output?.truncated) body.push('Output truncated')
  return entry(message.id, failed ? 'error' : 'code', (failed ? 'Failed · ' : 'Run ') + string(command),
    body.filter(Boolean).join('\n'), message.time)
}

function assistantEntries(message) {
  const { id, time } = message
  const entries = []
  list(message.content).forEach((part, index) => {
    if (!visible(part)) return
    const key = id + ':' + index
    if (part.type === 'tool') entries.push(toolEntry(key + ':' + part.id, part))
    if (part.type === 'text' && string(part.text)) {
      const suffix = message.finish === 'length' ? '\n\nResponse truncated' : ''
      entries.push(entry(key, 'text', 'Response', part.text + suffix, time))
    }
    if (part.type === 'reasoning' && string(part.text)) {
      entries.push(entry(key, 'reasoning', 'Reasoning', part.text, part.time))
    }
  })
  if (message.retry) {
    const { attempt, at, error } = message.retry
    entries.push(entry(id + ':retry', 'error', 'Retry ' + attempt, string(error?.message), { created: at }))
  }
  if (message.error || message.finish === 'error' || message.finish === 'content-filter') {
    entries.push(entry(id + ':error', 'error', 'Response failed', string(message.error?.message), time))
  }
  return entries
}

function messagesToEntries(messages, incomplete = false, diffs = new Map()) {
  const entries = []
  let turn
  function appendDiff() {
    if (diffs.has(turn)) entries.push(entry(turn + ':diff', 'diff', 'File changes', diffs.get(turn)))
  }
  for (const message of messages) {
    if (!visible(message)) continue
    const { id, time, type } = message
    if (type === 'user') {
      appendDiff()
      const title = turn ? 'Parent follow-up' : incomplete ? 'Parent message' : 'Parent instructions'
      const body = [string(message.text), ...list(message.files).filter(visible).map(attachment)]
      entries.push(entry(id, 'instruction', title, body.filter(Boolean).join('\n'), time))
      turn = id
    }
    if (type === 'shell') entries.push(shellEntry(message))
    if (type === 'idle' && message.outcome === 'interrupted') {
      entries.push(entry(id, 'error', 'Interrupted', string(message.error?.message) || 'Session interrupted', time))
    } else if ((type === 'idle' && message.outcome === 'failed') ||
               (type === 'compaction' && message.status === 'failed')) {
      entries.push(entry(id, 'error', 'Failed', string(message.error?.message), time))
    }
    if (type === 'assistant') entries.push(...assistantEntries(message))
  }
  appendDiff()
  return entries
}

// Most edits already carry the patch. A write or a snapshot of changes
// outside those tools may need the aggregate diff for that user turn.
function missingPatch(message) {
  const saved = new Set()
  for (const part of list(message.content)) {
    if (!visible(part) || part.type !== 'tool' || part.state?.status !== 'completed') continue
    const files = list(part.state.metadata?.files).filter(file => visible(file) && string(file.patch))
    if (!files.length && ['edit', 'write', 'patch'].includes(part.name)) return true
    for (const file of files) saved.add(file.file)
  }
  return list(message.snapshot?.files).some(file => !saved.has(file))
}

function permissions(sessionId, requests) {
  const entries = []
  for (const request of requests) {
    if (!visible(request) || request.sessionID !== sessionId || !string(request.id)) continue
    const details = [string(request.message), ...list(request.resources).map(string)]
    entries.push(entry('permission:' + request.id, 'permission', 'Permission requested · ' + string(request.action),
      details.filter(Boolean).join('\n')))
  }
  return entries
}

async function readMessages(read, current) {
  const cursors = new Set()
  const messages = new Map()
  let query = '?order=desc'
  let incomplete = false
  while (current()) {
    const page = await read('/message' + query)
    if (!page?.cursor) {
      incomplete = true
      break
    }
    for (const message of page.data) {
      if (!string(message?.id)) incomplete = true
      else if (!messages.has(message.id)) messages.set(message.id, message)
    }
    const next = page.cursor.next
    if (next == null) break
    if (!string(next) || cursors.has(next)) {
      incomplete = true
      break
    }
    cursors.add(next)
    query = '?cursor=' + encodeURIComponent(next)
  }
  // Reverse messages only, keeping each message's original content indices.
  const ordered = Array.from(messages.values()).reverse()
  return { ordered, incomplete }
}

function questions(sessionId, forms) {
  const entries = []
  for (const form of forms) {
    if (!visible(form) || form.sessionID !== sessionId || !string(form.id)) continue
    const body = []
    for (const field of list(form.fields)) {
      if (!visible(field) || field.when?.length) continue
      body.push(string(field.title), string(field.description))
      for (const option of list(field.options).filter(visible)) body.push(string(option.label))
    }
    entries.push(entry('form:' + form.id, 'question', 'Question · ' + string(form.title),
      body.filter(Boolean).join('\n')))
  }
  return entries
}

async function loadHistory(sessionId, get, current = () => true, requests = {}) {
  const base = '/api/session/' + encodeURIComponent(sessionId)
  async function read(path) {
    try {
      const page = await get(base + path)
      if (current() && Array.isArray(page?.data)) return page
    } catch {
      // Transport failures and invalid responses both leave a gap in history.
    }
    return null
  }
  const { ordered, incomplete } = await readMessages(read, current)
  const diffs = new Map()
  let turn
  for (const message of ordered) {
    if (!visible(message)) continue
    if (message.type === 'user') turn = message.id
    if (message.type !== 'assistant') continue
    if (turn && missingPatch(message)) diffs.set(turn, '')
  }
  let detailsFailed = false
  // Bound independent diff reads, even when expanding a long session.
  const turns = Array.from(diffs.keys())
  for (let i = 0; i < turns.length && current(); i += 4) {
    await Promise.all(turns.slice(i, i + 4).map(async id => {
      const page = await read('/diff?from=' + encodeURIComponent(id) + '&context=3')
      if (!page) detailsFailed = true
      const patches = page?.data.filter(visible).map(patchText)
      diffs.set(id, patches?.join('\n\n') || (page ? 'No file changes' : 'Diff unavailable'))
    }))
  }
  // A request can exist without an active tool. Retain projected text only
  // for the active watch and renew it on request lifecycle events.
  if (!current()) return { entries: [], phase: 'empty' }
  if (!requests.entries) {
    const [pending, forms] = await Promise.all([read('/permission'), read('/form')])
    requests.entries = [
      ...permissions(sessionId, pending?.data || []), ...questions(sessionId, forms?.data || [])
    ]
    requests.incomplete = !pending || !forms
  }
  if (!current()) return { entries: [], phase: 'empty' }
  const entries = messagesToEntries(ordered, incomplete, diffs)
  entries.push(...requests.entries)
  if (incomplete || detailsFailed || requests.incomplete) {
    return { entries, phase: entries.length ? 'partial' : 'error' }
  }
  return { entries, phase: entries.length ? 'ready' : 'empty' }
}

module.exports = { loadHistory, messagesToEntries }
