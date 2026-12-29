function add(parent, tag, className = '', text = '') {
  const node = document.createElement(tag)
  node.className = className
  node.textContent = text
  parent.append(node)
  return node
}

function control(parent, className, label, action) {
  const button = add(parent, 'button', className)
  button.setAttribute('aria-label', label)
  button.onclick = action
  return button
}

function elapsed(seconds) {
  const mins = Math.floor(seconds / 60)
  if (mins && seconds % 60 === 0) return mins + 'm'
  return (mins ? mins + 'm ' : '') + seconds % 60 + 's'
}

function timestamp(offset, precise) {
  const start = Date.UTC(2026, 0, 1, 14, 32)
  return new Date(start + Math.round(offset * 1000)).toISOString().slice(11, precise ? 21 : 19)
}

function writeContent(node, item) {
  node.replaceChildren()
  if (item.icon === 'diff') {
    for (const line of item.text.split('\n')) {
      const kind = line.startsWith('+') ? 'added' : line.startsWith('-') ? 'removed' : ''
      add(node, 'code', kind, line)
    }
  } else {
    node.textContent = item.text
    node.classList.toggle('mono', ['terminal', 'file', 'search'].includes(item.icon))
  }
}

function createEntry(list, agent, item, onToggle) {
  const row = add(list, 'div', 'entry')
  const toggle = control(row, 'item', item.title, () => {
    toggleEntry(agent, item)
    render()
    onToggle()
  })
  toggle.append(icon('right'), icon(item.icon))
  add(toggle, 'span', '', item.title)
  const duration = add(toggle, 'span', 'duration')
  const detail = add(row, 'div', 'detail')
  const time = add(detail, 'div', 'timestamp')
  const content = add(detail, 'div')

  function render() {
    toggle.setAttribute('aria-expanded', item.open)
    detail.hidden = !item.open
    duration.textContent = item.streaming ? 'Streaming' : item.duration ? item.duration + 's' : ''
    const precise = item.duration % 1 !== 0
    time.textContent = timestamp(item.at, precise)
    if (item.duration && !item.streaming) time.textContent += ' – ' + timestamp(item.at + item.duration, precise)
    writeContent(content, item)
  }
  render()
  return render
}

function makeResizable(handle, feed, update) {
  function resize(value) {
    feed.classList.add('manual')
    feed.style.height = Math.min(feed.closest('.panel').clientHeight * 0.8, Math.max(84, value)) + 'px'
    update()
  }
  handle.onpointerdown = event => {
    const start = event.clientY
    const height = feed.offsetHeight
    handle.setPointerCapture(event.pointerId)
    handle.onpointermove = move => resize(height + move.clientY - start)
    handle.onlostpointercapture = () => { handle.onpointermove = null }
  }
  handle.onclick = event => {
    if (event.detail === 0 || event.detail === 2) {
      feed.classList.remove('manual')
      feed.style.height = ''
      update()
    }
  }
  handle.onkeydown = event => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
    event.preventDefault()
    resize(feed.offsetHeight + (event.key === 'ArrowUp' ? -24 : 24))
  }
}

function createFeed(parent, agent) {
  const box = add(parent, 'div', 'feed-box')
  const bar = add(box, 'div', 'feed-bar')
  add(bar, 'strong', '', 'Activity')
  const label = add(bar, 'label', 'auto', 'Auto-expand')
  const auto = add(label, 'input')
  auto.type = 'checkbox'
  auto.onchange = () => { agent.auto = auto.checked }

  const viewport = add(box, 'div', 'viewport')
  const list = add(viewport, 'div', 'feed')
  list.setAttribute('role', 'region')
  list.setAttribute('aria-label', agent.type + ' activity')
  list.tabIndex = 0
  const jump = control(viewport, 'jump', 'Jump to latest', () => {
    following = true
    restore()
    list.focus({ preventScroll: true })
  })
  jump.append(icon('down'), 'Jump to latest')
  jump.hidden = true
  const handle = control(box, 'grip', 'Resize ' + agent.type + ' activity', null)
  handle.title = 'Drag or use arrow keys to resize. Double-click or press Enter for automatic height.'

  let following = true
  let position = 0
  function measure() {
    if (!list.clientHeight) return
    position = list.scrollTop
    following = list.scrollHeight - list.clientHeight - position < 3
    jump.hidden = following
  }
  function restore() {
    if (!list.clientHeight) return
    list.scrollTop = following ? list.scrollHeight : position
    measure()
  }
  list.onscroll = measure
  makeResizable(handle, list, restore)
  new ResizeObserver(restore).observe(list)

  // Keep the existing rows, their keyboard focus and the reader's scroll anchor.
  const entries = new Map()
  const outerList = box.closest('.list')
  function update() {
    if (!agent.expanded) {
      box.hidden = true
      return
    }
    const bottom = box.getBoundingClientRect().bottom
    const bounds = outerList.getBoundingClientRect()
    const wasVisible = bottom > bounds.top && bottom <= bounds.bottom
    box.hidden = false
    auto.checked = agent.auto
    for (const item of agent.entries) {
      if (!entries.has(item)) {
        entries.set(item, createEntry(list, agent, item, () => {
          auto.checked = agent.auto
          if (item === agent.entries.at(-1) && item.open) {
            following = true
            restore()
          } else measure()
          box.scrollIntoView({ block: 'nearest' })
        }))
      }
    }
    entries.get(agent.entries.at(-1))()
    restore()
    // Keep an already visible feed in view as it grows, without chasing an offscreen card.
    if (wasVisible && following && box.getBoundingClientRect().bottom > bottom) {
      box.scrollIntoView({ block: 'nearest' })
    }
  }
  return update
}

function showCounts(node, agents) {
  const counts = summary(agents)
  node.replaceChildren()
  add(node, 'strong', '', counts.total + (counts.total === 1 ? ' subagent' : ' subagents'))
  add(node, 'span', 'Working').append(icon('Working'), counts.working + ' working')
  if (counts.attention) {
    add(node, 'span', 'Permission').append(icon('Permission'), counts.attention + ' need' +
      (counts.attention === 1 ? 's' : '') + ' attention')
  }
}

function createCard(node, agent, chat, select) {
  const card = add(node, 'article', 'assignment')
  card.setAttribute('aria-label', agent.type + ' · ' + agent.title)
  const head = add(card, 'div', 'head')
  const disclosure = control(head, 'disclose', agent.title, () => {
    agent.expanded = !agent.expanded
    update()
    if (agent.expanded) card.scrollIntoView({ block: 'nearest' })
  })
  disclosure.append(icon('right'))
  const name = add(disclosure, 'span', 'name')
  add(name, 'strong', '', agent.title)
  const meta = add(name, 'span', 'meta', agent.type)
  const badge = add(meta, 'span')
  const open = control(head, 'open', 'Open ' + agent.type + ' session', () => select(agent))
  open.title = 'Open session'
  open.append(icon('arrow'))
  const activity = add(card, 'div', 'activity')
  const timings = add(card, 'div', 'timings')
  const updateFeed = createFeed(card, agent)
  const branch = control(card, 'branch', agent.type + ' subagents', () => {
    agent.childrenHidden = !agent.childrenHidden
    update()
  })
  const children = add(node, 'div', 'children')

  function update() {
    card.setAttribute('aria-current', chat.selected === agent)
    disclosure.setAttribute('aria-expanded', agent.expanded)
    badge.className = 'badge ' + agent.status
    badge.replaceChildren(icon(agent.status), agent.status)
    const last = agent.entries.at(-1)
    activity.replaceChildren(icon(last.icon), last.streaming ? 'Writing response…' : last.title)
    const done = agent.status === 'Idle' || agent.status === 'Completed'
    const prefix = done ? 'Took ' : agent.status === 'Working' ? 'Running ' : 'Elapsed '
    const seconds = (done ? agent.updated : chat.now) - agent.started
    const age = chat.now - agent.updated
    timings.textContent = prefix + elapsed(seconds) + ' · Last activity ' + (age ? elapsed(age) + ' ago' : 'just now')

    const nested = family(chat, agent.id)
    children.hidden = agent.childrenHidden
    branch.hidden = !nested.length
    if (nested.length) {
      branch.setAttribute('aria-expanded', !agent.childrenHidden)
      const counts = summary(nested)
      let text = counts.total + ' subagents'
      if (agent.childrenHidden) text += ' · ' + counts.working + ' working' +
        (counts.attention ? ' · ' + counts.attention + ' needs attention' : '')
      branch.replaceChildren(icon(agent.childrenHidden ? 'plus' : 'minus'), text)
    }
    updateFeed()
  }
  return { children, card, update }
}

function createPanel(container, chat, select) {
  const panel = add(container, 'section', 'panel')
  const counts = add(panel, 'div', 'counts')
  const list = add(panel, 'div', 'list')
  const views = new Map()
  function update() {
    showCounts(counts, chat.agents)
    for (const agent of chat.agents) {
      if (!views.has(agent.id)) {
        const parent = agent.parent ? views.get(agent.parent).children : list
        views.set(agent.id, createCard(add(parent, 'div', 'node'), agent, chat, select))
      }
      views.get(agent.id).update()
    }
  }

  function reveal(agent) {
    if (agent.parent) chat.agents.find(a => a.id === agent.parent).childrenHidden = false
    update()
    const card = views.get(agent.id).card
    const top = card.getBoundingClientRect().top - list.getBoundingClientRect().top
    if (top < 0 || top + card.clientHeight > list.clientHeight) list.scrollTop += top - 8
  }
  return { panel, update, reveal }
}
