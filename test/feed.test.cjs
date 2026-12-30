const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { pathToFileURL } = require('node:url')
const { runInNewContext } = require('node:vm')

// Exercise the plugin boundary without installing the host or touching a session.
const ui = {}
for (const type of ['col', 'row', 'frame', 'box', 'divider', 'switch', 'button', 'virtualList']) {
  ui[type] = (props = {}, children = []) => ({ type, props, children })
}
for (const type of ['text', 'rich', 'icon']) {
  ui[type] = (value, props) => ({ type, value, props, children: [] })
}
const plugin = {}
// A file URL lets Node attribute the isolated UI tests to the shipped module.
const source = pathToFileURL(require.resolve('../plugin/feed'))
runInNewContext(readFileSync(source, 'utf8'), {
  module: plugin,
  require(name) {
    assert.equal(name, '@opencode/ui')
    return ui
  }
}, { filename: source.href })

function flatten(node) {
  if (!node) return []
  const { count, renderRow } = node.props
  const children = renderRow ? Array.from({ length: count }, (_, i) => renderRow(i)) : node.children
  return [node, ...children.flatMap(flatten)]
}

function feed(key, entries, phase = 'ready') {
  const events = []
  const state = { auto: false, openEntries: new Set() }
  const options = {
    key, entries, phase, state, width: 280, height: 600,
    invalidate: () => events.push('invalidate'),
    setAuto: value => events.push(value),
    toggleEntry: entry => events.push(entry),
    retry: () => events.push('retry')
  }
  function render() {
    const nodes = flatten(plugin.exports.renderFeed({ Handler: fn => fn }, options))
    const find = type => nodes.find(node => node.type === type)?.props
    return {
      nodes, find,
      scroll: nodes.find(node => node.props.scrollY)?.props,
      grip: nodes.find(node => node.props.label === 'Resize activity')?.props,
      drag: nodes.find(node => node.type === 'col' && node.props.onDrag)?.props.onDrag,
      jump: nodes.find(node => node.props.text === '↓ Jump to latest')?.props,
      text: nodes.filter(node => node.type === 'text').map(node => node.value)
    }
  }
  return { render, options, state, events }
}

const reply = () => ({ id: 'a', title: 'Review', kind: 'text', text: 'Reading', started: 1000 })

test('short activity grows naturally, capped at half of the available panel height', () => {
  const { render, options } = feed('short', [reply()])
  const { scroll, jump } = render()
  assert.equal(scroll.h, undefined)
  assert.equal(scroll.maxH, 300)
  assert.equal(scroll.stickBottom, true)
  assert.equal(jump, undefined)
  options.height = 320
  assert.equal(render().scroll.maxH, 160)
})

test('drag and keyboard resize one feed, clamp temporarily on shrink and reset on Enter', () => {
  const entries = Array.from({ length: 20 }, (_, id) => ({ ...reply(), id: String(id) }))
  const a = feed('first', entries)
  const b = feed('second', entries)
  a.state.auto = true
  const { grip } = a.render()
  assert.equal(grip.focusable, true)
  assert.equal(grip.cursor, 'ns-resize')
  a.render().drag({ phase: 'down' })
  a.render().drag({ phase: 'move', dy: -45 })
  assert.equal(a.render().scroll.h, 255)
  a.render().drag({ phase: 'move', dy: -80 })
  a.render().drag({ phase: 'up' })
  assert.equal(a.render().scroll.h, 220)
  assert.equal(b.render().scroll.h, undefined)
  a.options.height = 200
  assert.ok(a.render().scroll.h <= 160)
  a.options.height = 600
  assert.equal(a.render().scroll.h, 220)
  for (const keyName of ['ArrowUp', 'ArrowDown', 'Enter']) {
    assert.ok(grip.keys.includes(keyName))
    a.render().grip.onKey({ keyName })
    const expected = { ArrowUp: 196, ArrowDown: 220, Enter: undefined }
    assert.equal(a.render().scroll.h, expected[keyName])
  }
  assert.equal(a.state.auto, true)
  assert.deepEqual(a.events, Array(5).fill('invalidate'))
})

test('paused readers keep stable row identities through streaming, prepends and expansion', () => {
  const entries = [reply()]
  const a = feed('one', entries)
  const b = feed('two', [reply()])
  a.state.openEntries.add('a')
  const before = a.render()
  const original = before.find('virtualList')
  assert.equal(original.scrollY, false)
  const row = original.rowKey(0)
  assert.notEqual(before.scroll.key, b.render().scroll.key)
  before.scroll.onScroll({ y: 30, maxY: 200 })
  a.render().scroll.onScroll({ y: 10, maxY: 200 })
  entries[0].text += ' more'
  entries.unshift({ ...reply(), id: 'older' })
  a.state.openEntries.add('older')
  const paused = a.render()
  const list = paused.find('virtualList')
  assert.equal(list.rowKey(1), row)
  assert.equal(paused.scroll.key, before.scroll.key)
  assert.equal(list.key, original.key)
  assert.notEqual(list.version, original.version)
  assert.ok(paused.text.includes('Reading more'))
  assert.ok(paused.jump.pin || paused.nodes.some(node => node.props.pin))
  assert.equal(paused.scroll.stickBottom, false)
  assert.equal(b.render().scroll.stickBottom, true)
  assert.equal(b.render().jump, undefined)
  assert.deepEqual(a.events, ['invalidate'])
  paused.jump.onPress()
  const resumed = a.render()
  assert.equal(resumed.scroll.stickBottom, true)
  assert.notEqual(resumed.scroll.key, paused.scroll.key)
  const target = resumed.find('virtualList')
  assert.equal(target.scrollToIndex, target.count - 1)
  assert.equal(target.rowKey(target.scrollToIndex), 'end')
  assert.equal(target.renderRow(target.scrollToIndex).props.h, 1)
  paused.scroll.onScroll({ y: 0, maxY: 200 })
  assert.equal(a.render().jump, undefined)
  assert.equal(resumed.jump, undefined)
  assert.equal(a.state.auto, false)
  assert.deepEqual(a.events, ['invalidate', 'invalidate'])
  assert.deepEqual(b.events, [])
})

test('a removed reading anchor leaves the feed paused until the reader reaches the bottom', () => {
  const entries = [reply(), { ...reply(), id: 'later' }]
  const a = feed('removed', entries)
  const { scroll, find } = a.render()
  scroll.onScroll({ y: 198, maxY: 200 })
  find('virtualList').onVisibleRows({ first: 0, last: 2 })
  assert.equal(a.state.anchorId, 'later')
  entries.pop()
  a.state.restoreAnchor = true
  const restored = a.render()
  assert.equal(restored.find('virtualList').scrollToIndex, undefined)
  assert.equal(restored.scroll.stickBottom, false)
  restored.scroll.onScroll({ y: 199, maxY: 200 })
  assert.equal(a.render().scroll.stickBottom, true)
  assert.deepEqual(a.events, ['invalidate', 'invalidate'])
})

test('returning to the bottom manually resumes following, including a growing last entry', () => {
  const a = feed('one', [reply()])
  a.state.openEntries.add('a')
  a.render().scroll.onScroll({ fy: 0.3 })
  assert.ok(a.render().jump)
  a.render().scroll.onScroll({ fy: 1 })
  const before = a.render()
  assert.equal(before.jump, undefined)
  a.options.entries[0].text += ' progress'
  const updated = a.render()
  assert.equal(updated.scroll.stickBottom, true)
  assert.equal(updated.scroll.key, before.scroll.key)
  assert.ok(updated.text.includes('Reading progress'))
  assert.notEqual(before.find('virtualList').version, updated.find('virtualList').version)
})

test('a paused feed restores its entry by ID on remount after earlier history arrives', () => {
  const entries = [reply(), { ...reply(), id: 'later' }]
  const a = feed('return', entries)
  const before = a.render()
  before.scroll.onScroll({ y: 30, maxY: 500 })
  before.find('virtualList').onVisibleRows({ first: 1 })
  entries.unshift({ ...reply(), id: 'earlier' })
  a.state.restoreAnchor = true
  assert.equal(a.render().find('virtualList').scrollToIndex, 2)
  assert.equal(a.render().find('virtualList').scrollToIndex, undefined)
  a.render().jump.onPress()
  assert.equal(a.state.anchorId, undefined)
})

test('the native header and entry toggles delegate state changes to the card', () => {
  const entry = { ...reply(), title: 'Parent instructions', kind: 'instruction' }
  const a = feed('instructions', [entry])
  a.options.width = 160
  const folded = a.render()
  assert.ok(folded.text.includes('Activity'))
  assert.ok(folded.text.includes('Auto-expand'))
  assert.ok(folded.text.includes(entry.title))
  assert.ok(!folded.text.includes(entry.text))
  assert.equal(folded.find('switch').checked, false)
  folded.find('switch').onChange({ checked: true })
  folded.nodes.find(node => node.props.label === 'Expand Parent instructions').props.onPress()
  assert.deepEqual(a.events, [true, entry])
  a.state.openEntries.add('a')
  a.state.auto = true
  const open = a.render()
  assert.ok(open.text.includes(entry.text))
  assert.ok(!open.text.includes('Streaming'))
  assert.equal(open.find('switch').checked, true)
  const collapse = open.nodes.find(node => node.props.label === 'Collapse Parent instructions').props
  assert.ok(collapse.keys.includes('Enter'))
  collapse.onKey({ keyName: 'Enter' })
  assert.deepEqual(a.events, [true, entry, entry])
})

test('renders selectable literal content, subsecond local times and no active links', () => {
  const started = new Date(2026, 0, 1, 14, 32, 4, 100).getTime()
  const literal = '[Read](https://example.invalid) {1}\n  const n = 1'
  const a = feed('code', [
    { ...reply(), kind: 'code', started, ended: started + 350, text: literal },
    { ...reply(), id: 'b', title: 'Untrusted\u202e', kind: 'error', text: 'Error\x00' },
    { ...reply(), id: 'c', started: NaN, ended: Infinity }
  ])
  a.state.openEntries = new Set(['a', 'b', 'c'])
  const { text, nodes } = a.render()
  assert.ok(text.includes('0.35s'))
  assert.ok(text.includes('14:32:04.100 – 14:32:04.450'))
  assert.doesNotMatch(text.join(''), /[\u0000\u202e]|NaN|Infinity|Invalid Date/)
  const code = nodes.find(node => node.value === literal)
  assert.ok(code.props.mono && code.props.wrap && code.props.selectable)
  assert.ok(!nodes.some(node => node.props.onLink))
})

test('streaming and finished entries show their own timing and preserve diff line breaks', () => {
  const text = '+added\n-removed\n context\n'
  const a = feed('diff', [{ ...reply(), kind: 'diff', text, ended: 63000 }, { ...reply(), id: 'b' }])
  a.state.openEntries.add('a')
  const result = a.render()
  assert.ok(result.text.includes('1m 2s'))
  assert.ok(result.text.includes('Streaming'))
  const diff = result.nodes.find(node => node.type === 'rich')
  assert.ok(diff.props.selectable && diff.props.wrap && diff.props.mono)
  assert.equal(diff.value.map(span => span.text).join(''), text)
  assert.equal(diff.value[0].color, 'status-success')
  assert.equal(diff.value[1].color, 'status-danger')
})

test('a running tool switches to precise elapsed time even when only its end has milliseconds', () => {
  const started = new Date(2026, 0, 1, 9, 8, 7).getTime()
  const tool = { ...reply(), kind: 'tool', started }
  const a = feed('tool', [tool])
  a.state.openEntries.add('a')
  const timing = () => a.render().nodes.filter(node => node.props.tabular).map(node => node.value)
  assert.deepEqual(timing(), ['Running', '09:08:07'])
  tool.ended = started + 5
  assert.deepEqual(timing(), ['0.005s', '09:08:07.000 – 09:08:07.005'])
})

test('invalid end times preserve only the valid start and never show a negative duration', () => {
  const started = new Date(2026, 0, 1, 9, 8, 7).getTime()
  for (const ended of [started - 1, Infinity]) {
    const a = feed('invalid', [{ ...reply(), started, ended }])
    a.state.openEntries.add('a')
    const stamps = a.render().nodes.filter(node => node.props.tabular)
    assert.deepEqual(stamps.map(node => node.value), ['09:08:07'])
  }
})

test('unknown activity without a title or timestamps remains readable and expandable', () => {
  const entry = { id: 'other', kind: 'unknown', title: '', text: 'one\r\ntwo\rthree' }
  const a = feed('other', [entry])
  const folded = a.render()
  assert.ok(folded.nodes.some(node => node.type === 'icon' && node.value === 'comment'))
  folded.nodes.find(node => node.props.label === 'Expand Activity').props.onPress()
  assert.deepEqual(a.events, [entry])
  a.state.openEntries.add(entry.id)
  const expanded = a.render()
  assert.ok(expanded.text.includes('one\ntwo\nthree'))
  assert.ok(!expanded.nodes.some(node => node.props.tabular))
})

test('load states show feedback and only failures offer retry, retaining partial content', () => {
  for (const phase of ['loading', 'empty', 'error', 'partial']) {
    const a = feed(phase, phase === 'partial' ? [reply()] : [], phase)
    const result = a.render()
    assert.ok(result.nodes.some(node => ['status', 'alert'].includes(node.props.role)))
    const retry = result.nodes.find(node => node.props.text === 'Retry')
    if (phase === 'error' || phase === 'partial') {
      retry.props.onPress()
      assert.deepEqual(a.events, ['retry'])
    } else assert.equal(retry, undefined)
    if (phase === 'partial') assert.ok(result.text.includes('Review'))
  }
})

test('resizing a single long expanded response starts at the automatic cap', () => {
  const a = feed('tall', [{ ...reply(), text: 'long response\n'.repeat(100) }])
  a.state.openEntries.add('a')
  a.render().grip.onKey({ keyName: 'ArrowUp' })
  assert.equal(a.render().scroll.h, 276)
})

test('the first resize accounts for wrapped lines, empty content and folded rows', () => {
  const a = feed('short', [
    { ...reply(), text: '12345678901' },
    { ...reply(), id: 'empty', text: '', started: null },
    { ...reply(), id: 'folded', text: 'hidden\n'.repeat(100) }
  ])
  a.options.width = 101 // Ten characters per line after padding.
  a.state.openEntries = new Set(['a', 'empty'])
  const { drag } = a.render()
  drag({ phase: 'down' })
  drag({ phase: 'move', dy: 20 })
  // Three headers, timestamp and padding, three text lines, then the drag.
  assert.equal(a.render().scroll.h, 3 * 30 + 30 + 10 + 3 * 17 + 20)
})

test('resizing ignores invalid or cancelled gestures and redraws only when height changes', () => {
  const a = feed('drag', [reply()])
  const { drag } = a.render()
  const move = dy => drag({ phase: 'move', dy })
  move(100)
  drag({ phase: 'down' })
  move(undefined)
  move(Infinity)
  move(NaN)
  assert.equal(a.render().scroll.h, undefined)
  move(-100)
  assert.equal(a.render().scroll.h, 84)
  move(-200)
  move(600)
  assert.equal(a.render().scroll.h, 480)
  drag({ phase: 'move', cancelled: true, dy: 100 })
  move(100)
  assert.equal(a.render().scroll.h, 480)
  assert.deepEqual(a.events, ['invalidate', 'invalidate'])
})
