const ui = require('@opencode/ui')

/**
 * @typedef {{id: string, title: string, kind: string, text: string,
 *   started?: number | null, ended?: number | null}} Entry
 * @typedef {{auto: boolean, openEntries: Set<string>, paused?: boolean,
 *   jumpVersion?: number, feedVersion?: number, feedHeight?: number, dragStart?: number,
 *   restoreAnchor?: boolean, anchorId?: string}} FeedState
 * @typedef {{key: string, width: number, height: number, entries: Entry[], state: FeedState,
 *   phase: 'loading' | 'ready' | 'empty' | 'partial' | 'error',
 *   invalidate: () => void, toggleEntry: (entry: Entry) => void,
 *   setAuto: (value: boolean) => void, retry: () => void}} FeedOptions
 */

const rowHeight = 30
/** @type {Record<string, BuiltinIconName>} */
const icons = {
  instruction: 'prompt', text: 'speech-bubble', tool: 'terminal', code: 'code',
  question: 'speech-bubble', permission: 'lock', reasoning: 'brain',
  diff: 'code-lines', error: 'warning', file: 'file-document', search: 'magnifying-glass'
}

/** @param {string} value */
function visible(value) {
  return (value || '').replace(/\r\n?/g, '\n')
    .replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, '�')
}

/** @param {Date} date @param {boolean} precise */
function clock(date, precise) {
  const parts = [date.getHours(), date.getMinutes(), date.getSeconds()]
  const time = parts.map(n => String(n).padStart(2, '0')).join(':')
  return precise ? time + '.' + String(date.getMilliseconds()).padStart(3, '0') : time
}

/** @param {Entry} entry */
function timing({ started, ended, kind }) {
  if (typeof started !== 'number') return {}
  const start = new Date(started)
  if (!Number.isFinite(start.getTime())) return {}
  if (ended == null) {
    const duration = kind === 'text' ? 'Streaming' : kind === 'tool' ? 'Running' : ''
    return { stamp: clock(start, false), duration }
  }
  const end = new Date(ended)
  if (ended < started || !Number.isFinite(end.getTime())) return { stamp: clock(start, false) }
  const precise = !!(started % 1000 || ended % 1000)
  const seconds = (ended - started) / 1000
  const minutes = Math.floor(seconds / 60)
  const duration = minutes ? minutes + 'm ' + Math.floor(seconds % 60) + 's' : seconds + 's'
  return { stamp: clock(start, precise) + ' – ' + clock(end, precise), duration }
}

/** @param {Entry} entry */
function content(entry) {
  const text = visible(entry.text)
  /** @type {UiTextProps} */
  const style = { w: 'full', wrap: true, selectable: true, size: 12, lineHeight: 17 }
  if (entry.kind === 'diff') {
    const lines = text.split('\n')
    return ui.rich(lines.map((line, i) => ({
      text: line + (i + 1 < lines.length ? '\n' : ''),
      color: line.startsWith('+') ? 'status-success' : line.startsWith('-') ? 'status-danger' : 'text-base'
    })), { ...style, mono: true })
  }
  return ui.text(text, {
    ...style, mono: ['tool', 'code', 'terminal', 'file', 'search'].includes(entry.kind),
    color: entry.kind === 'error' ? 'status-danger' : 'text-base'
  })
}

/** @param {View} view @param {FeedOptions} options @param {Entry} entry */
function entryRow(view, options, entry) {
  const open = options.state.openEntries.has(entry.id)
  const title = visible(entry.title) || 'Activity'
  const { stamp, duration } = timing(entry)
  const icon = Object.hasOwn(icons, entry.kind) ? icons[entry.kind] : 'comment'
  const toggle = view.Handler(() => options.toggleEntry(entry))
  return ui.col({ w: 'full' }, [
    ui.divider(),
    ui.frame({
      direction: 'row', w: 'full', minH: rowHeight - 1, px: 5, py: 5, gap: 4, align: 'center',
      role: 'button', focusable: true, hover: 'surface-hover', cursor: 'pointer',
      label: (open ? 'Collapse ' : 'Expand ') + title,
      keys: ['Enter'], onKey: toggle, onPress: toggle
    }, [
      ui.icon(open ? 'chevron-down' : 'chevron-right', { size: 13, color: 'icon-weak' }),
      ui.icon(icon, { size: 14, color: 'icon-weak' }),
      ui.text(title, { size: 12, grow: 1, shrink: true, minW: 0, wrap: true }),
      duration ? ui.text(duration, { size: 11, tabular: true, color: 'text-weak' }) : null
    ]),
    open ? ui.col({ w: 'full', pl: 22, pr: 9, pb: 10, gap: 4 }, [
      stamp ? ui.text(stamp, { size: 11, tabular: true, color: 'text-weak', wrap: true }) : null,
      content(entry)
    ]) : null
  ])
}

const notices = {
  loading: 'Loading activity…',
  empty: 'No activity yet.',
  partial: 'Some activity could not be loaded.',
  error: 'Could not load activity.'
}

/** @param {View} view @param {FeedOptions} options */
function notice(view, { phase, retry }) {
  if (phase === 'ready') return null
  const failed = phase === 'partial' || phase === 'error'
  return ui.row({ w: 'full', pad: 8, gap: 5, align: 'center', wrap: true }, [
    ui.text(notices[phase], {
      role: failed ? 'alert' : 'status', color: failed ? 'status-warning' : 'text-weak',
      size: 12, wrap: true, shrink: true
    }),
    failed ? ui.button({ text: 'Retry', size: 'small', onPress: view.Handler(() => retry()) }) : null
  ])
}

/** @param {View} view @param {FeedOptions} options */
function viewport(view, options) {
  const { key, state, entries, height, invalidate } = options
  const paused = !!state.paused
  const jumpVersion = state.jumpVersion
  const scrollKey = key + ':scroll:' + (jumpVersion || 0)

  /** @param {UiEvent} event */
  function onScroll({ y, maxY, fy }) {
    if (jumpVersion !== state.jumpVersion) return
    const away = y != null && maxY != null ? maxY - y > 1 : fy != null && fy < 1
    if (away === !!state.paused) return
    state.paused = away
    invalidate()
  }

  function jump() {
    // Contract 1.22 has no offset setter. Start a fresh bottom-sticky viewport
    // for this feed only. Keep the enclosing card and panel identities intact.
    state.jumpVersion = (state.feedVersion || 0) + 1
    state.paused = false
    state.anchorId = undefined
    invalidate()
  }

  // The host anchors measured rows by key. Invalidate visible rows even when
  // a stream changes the text of the last entry without appending a new row.
  state.feedVersion = (state.feedVersion || 0) + 1
  const end = entries.length
  const anchor = state.restoreAnchor && paused ? entries.findIndex(entry => entry.id === state.anchorId) : -1
  state.restoreAnchor = false
  const maxH = Math.floor(height * (state.feedHeight == null ? 0.5 : 0.8))
  return ui.col({ key: key + ':viewport', w: 'full' }, [
    ui.col({
      key: scrollKey, role: 'region', label: 'Activity', w: 'full', focusable: true,
      maxH, h: state.feedHeight == null ? undefined : Math.min(maxH, state.feedHeight),
      scrollY: true, stickBottom: !paused, onScroll: view.Handler(onScroll)
    }, [
      ui.virtualList({
        key: key + ':entries', w: 'full', scrollY: false, count: end + 1,
        estimatedRowHeight: rowHeight, version: state.feedVersion,
        // A final response can exceed the viewport. Target its trailing edge
        // only on explicit jumps and let stickBottom handle subsequent growth.
        scrollToIndex: jumpVersion === state.feedVersion ? end : anchor >= 0 ? anchor : undefined,
        onVisibleRows: view.Handler(event => {
          // On remount Desktop scrolls the target into view from above.
          // Restore the trailing visible row to keep the same passage visible.
          const index = Math.max(event.first, (event.last ?? event.first) - 1)
          if (state.paused && entries[index]) state.anchorId = entries[index].id
        }),
        rowKey: i => i === end ? 'end' : 'entry:' + entries[i].id,
        renderRow: i => i === end ? ui.box({ h: 1 }) : entryRow(view, options, entries[i])
      })
    ]),
    paused ? ui.frame({
      w: 'full', pin: { bottom: 6, left: 0 }, align: 'center', raise: true,
      focusReturn: key + ':viewport'
    }, [
      ui.button({ text: '↓ Jump to latest', size: 'small', onPress: view.Handler(jump) })
    ]) : null
  ])
}

// Contract 1.22 does not expose a column's measured height. Estimate only the
// first gesture's origin. Native layout owns auto sizing and line wrapping.
/** @param {FeedOptions} options */
function initialHeight({ entries, height, width, state }) {
  const cap = Math.floor(height / 2)
  const columns = Math.max(1, Math.floor((width - 31) / 7))
  let total = entries.length * rowHeight
  for (const entry of entries) {
    if (total >= cap) return cap
    if (!state.openEntries.has(entry.id)) continue
    total += entry.started == null ? 10 : 30
    for (const line of (entry.text || '').split('\n')) {
      total += 17 * Math.max(1, Math.ceil(line.length / columns))
      if (total >= cap) return cap
    }
  }
  return total
}

/** @param {View} view @param {FeedOptions} options */
function resizeGrip(view, options) {
  const { key, state, height, invalidate } = options
  const limit = Math.floor(height * 0.8)
  function current() {
    return state.feedHeight == null ? initialHeight(options) : Math.min(limit, state.feedHeight)
  }

  /** @param {number | undefined} value */
  function resize(value) {
    const next = value == null ? undefined : Math.min(limit, Math.max(84, value))
    if (next === state.feedHeight) return
    state.feedHeight = next
    invalidate()
  }

  /** @param {UiEvent} event */
  function onDrag({ phase, dy, cancelled }) {
    if (cancelled || phase === 'up') state.dragStart = undefined
    else if (phase === 'down') state.dragStart = current()
    else if (phase === 'move' && state.dragStart != null && dy != null && Number.isFinite(dy)) {
      resize(state.dragStart + dy)
    }
  }

  /** @param {UiEvent} event */
  function onKey({ keyName }) {
    if (keyName === 'Enter') resize(undefined)
    if (keyName === 'ArrowUp') resize(current() - 24)
    if (keyName === 'ArrowDown') resize(current() + 24)
  }

  return ui.frame({
    key: key + ':resize', w: 'full', h: 16, center: true, focusable: true,
    role: 'group', label: 'Resize activity', cursor: 'ns-resize', hover: 'surface-hover',
    help: 'Drag or use ↑ and ↓ to resize. Press Enter for automatic height.',
    keys: ['ArrowUp', 'ArrowDown', 'Enter'], onKey: view.Handler(onKey)
  }, [
    // Desktop 2.6.6 delivers pointer drags to the column. The enclosing
    // frame owns keyboard focus and the accessible name.
    ui.col({ w: 'full', h: 16, center: true, onDrag: view.Handler(onDrag) }, [
      ui.box({ w: 32, h: 3, radius: 2, fill: 'border-strong' })
    ])
  ])
}

/** @param {View} view @param {FeedOptions} options */
function renderFeed(view, options) {
  return ui.col({
    key: options.key + ':feed', w: 'full', radius: 6, border: 'border-weak', fill: 'bg-base'
  }, [
    ui.row({ w: 'full', px: 9, py: 5, gap: 6, wrap: true, align: 'center', justify: 'between' }, [
      ui.text('Activity', { role: 'heading', size: 12, weight: 'semibold', color: 'text-strong' }),
      ui.row({ align: 'center', gap: 6 }, [
        ui.text('Auto-expand', { size: 12, color: 'text-weak' }),
        ui.switch({
          label: 'Auto-expand', checked: options.state.auto,
          onChange: view.Handler(event => options.setAuto(!!event.checked))
        })
      ])
    ]),
    notice(view, options),
    options.entries.length ? viewport(view, options) : null,
    options.entries.length ? resizeGrip(view, options) : null
  ])
}

module.exports = { renderFeed }
