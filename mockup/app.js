const byId = id => document.getElementById(id)
const monitor = byId('monitor')
const transcript = byId('transcript')
const play = byId('play')
const picker = byId('chat')
const next = byId('next')
let chats, panels, current, timer

function setTheme(dark) {
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  const button = byId('theme')
  button.title = dark ? 'Switch to light theme' : 'Switch to dark theme'
  button.setAttribute('aria-label', button.title)
  button.replaceChildren(icon(dark ? 'sun' : 'moon'))
  button.onclick = () => setTheme(!dark)
}
setTheme(matchMedia('(prefers-color-scheme: dark)').matches)

for (const button of document.querySelectorAll('[data-width]')) {
  button.onclick = () => {
    document.body.style.setProperty('--width', button.dataset.width + 'px')
    for (const other of button.parentElement.children) other.setAttribute('aria-pressed', other === button)
  }
}

function showConversation(show) {
  document.body.classList.toggle('show-chat', show)
  byId('view').textContent = show ? 'View monitor' : 'View chat'
}

function select(agent) {
  current.selected = agent
  if (agent) panels[picker.value].reveal(agent)
  else panels[picker.value].update()
  showConversation(Boolean(agent))
  renderThread()
  transcript.parentElement.parentElement.scrollTop = 0
}

function renderThread() {
  const agent = current.selected
  byId('back').hidden = !agent
  byId('subject').textContent = agent ? agent.title : current.title
  transcript.replaceChildren()
  if (agent) {
    add(transcript, 'p', 'caption', agent.type)
    for (const item of agent.entries) {
      const row = add(transcript, 'section', 'turn')
      add(row, 'strong').append(icon(item.icon), item.title)
      writeContent(add(row, 'div'), item)
    }
    return
  }

  add(transcript, 'p', 'question', current.prompt)
  add(transcript, 'strong', 'author').append(icon('branch'), 'Build')
  if (current === chats.search) {
    add(transcript, 'p', '', current.answer)
    return
  }
  const done = current.step === steps.length
  add(transcript, 'p', '', done ? 'The expiry check is in place. All three boundary tests passed and the reviewers have finished.' : current.answer)
  const diff = add(transcript, 'div', 'patch')
  const header = add(diff, 'div')
  header.append(icon('file'), 'src/auth/session.ts')
  add(header, 'span', 'plus', '+2')
  add(header, 'span', 'minus', '−1')
  writeContent(add(diff, 'div'), { icon: 'diff', text: patch })
  const test = current.agents.find(a => a.id === 'test')
  const note = add(transcript, 'div', 'note ' + test.status)
  note.append(icon(test.status), {
    Permission: 'Test-reviewer needs permission to run the boundary tests.',
    Working: 'Test-reviewer is running the boundary tests.',
    Completed: 'All three boundary tests passed.'
  }[test.status])
}

function playback() {
  const chat = chats.expiry
  const done = chat.step === steps.length
  const active = chat === current
  play.disabled = !active
  next.disabled = !active || done
  play.replaceChildren(icon(timer ? 'pause' : 'play'), timer ? 'Pause' : done ? 'Replay' : 'Play')
  const progress = document.querySelector('progress')
  progress.max = steps.length
  progress.value = chat.step
  byId('counter').textContent = chat.step + ' / ' + steps.length
  let message = 'Session expiry · Simulated activity'
  if (chat.step) {
    const id = steps[chat.step - 1][0]
    const agent = chat.agents.find(a => a.id === id)
    message = agent.type + ' · ' + agent.entries.at(-1).title
  }
  if (done) message = 'Review complete'
  byId('event').textContent = active ? message : 'Return to Session expiry to continue playback'
}

function pause() {
  clearInterval(timer)
  timer = null
}

function tick() {
  if (!advance(current)) return
  panels.expiry.update()
  if (current.step === steps.length) pause()
  renderThread()
  playback()
}

function switchChat() {
  pause()
  current = chats[picker.value]
  for (const [id, view] of Object.entries(panels)) view.panel.hidden = id !== picker.value
  panels[picker.value].update()
  showConversation(false)
  renderThread()
  playback()
}

function restart() {
  monitor.replaceChildren()
  chats = createReview()
  panels = {}
  for (const [id, chat] of Object.entries(chats)) panels[id] = createPanel(monitor, chat, select)
  picker.value = 'expiry'
  switchChat()
}

byId('back').onclick = () => select(null)
byId('view').onclick = () => showConversation(!document.body.classList.contains('show-chat'))
byId('reset').onclick = restart
picker.onchange = switchChat
play.onclick = () => {
  if (timer) pause()
  else {
    if (current.step === steps.length) restart()
    timer = setInterval(tick, 1600)
    tick()
  }
  playback()
}
next.onclick = () => {
  pause()
  tick()
}
restart()
