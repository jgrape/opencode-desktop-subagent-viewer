const ui = require('@opencode/ui')

function assignment(row, width) {
  const offset = Math.min(row.depth * 22, Math.max(0, width - 190))
  const card = ui.col({
    grow: 1, shrink: true, minW: 0, pad: 10, gap: 4, radius: 8,
    fill: 'surface-1', border: 'border-weak', borderWidth: 1
  }, [
    ui.text(row.title, { size: 13, weight: 'semibold', color: 'text-strong', wrap: true }),
    ui.text(row.agent, { size: 12, color: 'text-weak', wrap: true })
  ])
  return ui.row({ w: 'full', pt: 7, align: 'start' }, [
    row.depth ? ui.col({ w: offset, align: 'end', pr: 4 }, [
      ui.col({ w: 12, h: 16, align: 'start' }, [ui.box({ w: 1, h: 16, fill: 'border-base' })]),
      ui.box({ w: 12, h: 1, fill: 'border-base' })
    ]) : null,
    card
  ])
}

const messages = {
  unselected: 'Select a session to see its subagents.',
  loading: 'Loading subagents…',
  empty: 'No subagents in this session.',
  partial: 'Some sessions could not be loaded. Showing available results.',
  error: 'Could not load this session family.'
}

function render(view, props, state, version, retry) {
  const { phase, rows } = state
  const failed = phase === 'partial' || phase === 'error'
  const total = phase === 'partial' ? rows.length + '+' : String(rows.length)
  return ui.col({ w: 'full', h: 'full', pad: 10, fill: 'bg-base' }, [
    ui.row({ w: 'full', align: 'center', justify: 'between', pb: 6 }, [
      ui.text('Subagents', { weight: 'semibold', size: 14, color: 'text-strong' }),
      rows.length || phase === 'empty' ? ui.badge({ text: total }) : null
    ]),
    messages[phase] ? ui.text(messages[phase], {
      size: 12, wrap: true, color: failed ? 'status-warning' : 'text-weak', py: 6
    }) : null,
    failed ? ui.button({ text: 'Retry', size: 'small', onPress: view.Handler(retry) }) : null,
    rows.length ? ui.virtualList({
      w: 'full', grow: 1, minH: 0, count: rows.length, estimatedRowHeight: 65,
      version, rowKey: i => rows[i].id,
      renderRow: i => assignment(rows[i], props.width)
    }) : null
  ])
}

module.exports = { render }
