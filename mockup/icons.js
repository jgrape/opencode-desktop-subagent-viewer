// A small, self-contained set of 24-unit line icons.
const paths = {
  arrow: 'M6 18 18 6M6 6h12v12',
  right: 'm9 6 6 6-6 6',
  left: 'M20 12H4m6-6-6 6 6 6',
  down: 'M12 4v16m-6-6 6 6 6-6',
  chevron: 'm6 9 6 6 6-6',
  Working: 'M2 12h5l3-8 4 16 3-8h5',
  Permission: 'M10.4 4.5a1.8 1.8 0 0 1 3.2 0L22 19a1.5 1.5 0 0 1-1.4 2H3.4A1.5 1.5 0 0 1 2 19ZM12 10v4m0 3v.2',
  Idle: 'M18 12a6 6 0 1 1-12 0 6 6 0 1 1 12 0',
  minus: 'M4 3h16q1 0 1 1v16q0 1-1 1H4q-1 0-1-1V4q0-1 1-1ZM8 12h8',
  file: 'M5 3h9l5 5v13H5ZM14 3v6h5M9 13h6m-6 4h6',
  message: 'M4 4h16v13H9l-5 4ZM8 9h8M8 12h5',
  lock: 'M5 10h14v11H5ZM8 10V7a4 4 0 0 1 8 0v3M12 14v3',
  search: 'M16 10a6 6 0 1 1-12 0 6 6 0 1 1 12 0Zm-1.5 4.5L21 21',
  Completed: 'M4 12l5 5L20 6',
  terminal: 'M3 5l7 7-7 7m10 0h8',
  branch: 'M6 7v10m0-4h5a6 6 0 0 0 6-6M3 2h6v5H3zm0 15h6v5H3zM14 2h6v5h-6z',
  diff: 'M3 7h8m-4-4v8m5 6h9',
  restart: 'M4 4v6h6M4 10a8.3 8.3 0 1 1 2 8',
  play: 'M6 4v16l13-8Z',
  pause: 'M8 5v14m8-14v14',
  step: 'M4 5v14l11-7ZM19 5v14',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1',
  moon: 'M20 14A9 9 0 0 1 10 3a9 9 0 1 0 10 11Z',
}
paths.plus = paths.minus + 'M12 8v8'

function icon(name) {
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  const path = document.createElementNS(ns, 'path')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  path.setAttribute('d', paths[name])
  svg.append(path)
  return svg
}
document.querySelectorAll('[data-icon]').forEach(node => node.replaceWith(icon(node.dataset.icon)))
