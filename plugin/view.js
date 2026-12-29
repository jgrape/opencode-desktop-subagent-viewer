const ui = require('@opencode/ui')
const { renderFeed } = require('./feed')

function indicator(icon, label, color) {
  return ui.row({ align: 'center', gap: 4, shrink: true }, [
    ui.icon(icon, { size: 13, color }),
    ui.text(label, { size: 12, color, wrap: true, shrink: true })
  ])
}

function assignment(view, props, model, row) {
  const offset = Math.min(row.depth * 20, Math.max(0, props.width - 210))
  const state = model.family.stateFor(row.id)
  const status = model.status.forRow(row)
  const toggle = view.Handler(() => model.toggle(row, state))
  const key = model.key + ':' + row.id
  const card = ui.col({
    key, grow: 1, shrink: true, minW: 0, pad: 9, gap: 5, radius: 8,
    fill: row.selected ? 'accent-subtle' : 'surface-1',
    border: row.selected ? 'accent' : 'border-weak', borderWidth: 1
  }, [
    ui.row({ w: 'full', align: 'start', gap: 3 }, [
      ui.frame({
        key: key + ':toggle', direction: 'row', grow: 1, shrink: true, minW: 0, gap: 4,
        role: 'button', focusable: true, hover: 'surface-hover', cursor: 'pointer',
        label: (state.expanded ? 'Collapse ' : 'Expand ') + row.title,
        keys: ['Enter'], onKey: toggle, onPress: toggle
      }, [
        ui.icon(state.expanded ? 'chevron-down' : 'chevron-right', { size: 15, color: 'icon-weak' }),
        ui.col({ grow: 1, shrink: true, minW: 0, gap: 5 }, [
          ui.text(row.title, { size: 13, weight: 'semibold', color: 'text-strong', wrap: true }),
          ui.row({ w: 'full', align: 'center', gap: 7, wrap: true }, [
            ui.text(row.agent, { size: 12, color: 'text-weak', wrap: true, shrink: true }),
            ui.row({ radius: 5, px: 5, py: 2, fill: 'bg-base' }, [
              indicator(status.icon, status.label, status.tone)
            ])
          ]),
          indicator(status.activityIcon, status.activity, 'text-base'),
          ui.text(status.timing, { size: 11, tabular: true, color: 'text-weak', wrap: true })
        ])
      ]),
      ui.iconButton({ ...row.open, onPress: view.Handler(() => task.spawn(row.open.onPress)) })
    ]),
    row.branch ? ui.button({ ...row.branch, onPress: view.Handler(() => model.branch(row)) }) : null,
    state.expanded && state.history ? renderFeed(view, {
      key, width: props.width - 40 - offset, height: props.height, state,
      entries: state.history.entries, phase: state.history.phase, invalidate: model.invalidate,
      toggleEntry: entry => model.live.toggleEntry(state, entry.id),
      setAuto: value => model.live.setAuto(state, value),
      retry: () => model.retry(row.id, state)
    }) : null
  ])
  return ui.row({ w: 'full', pt: 7, align: 'start' }, [
    offset ? ui.col({ w: offset, align: 'end', pr: 4 }, [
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

function render(view, props, model) {
  const { phase, rows, counts, total, version, family, error } = model
  const failed = phase === 'partial' || phase === 'error'
  const known = total > 0 || phase === 'empty'
  return ui.col({ w: 'full', h: 'full', pad: 10, fill: 'bg-base' }, [
    ui.row({ w: 'full', align: 'center', gap: 8, wrap: true, pb: 6 }, [
      ui.text('Subagents', { weight: 'semibold', size: 14, color: 'text-strong' }),
      known ? ui.badge({ text: String(total) + (phase === 'partial' ? '+' : '') }) : null,
      known ? indicator('waveform', counts.working + ' working', 'status-info') : null,
      counts.attention ? indicator('warning',
        counts.attention + (counts.attention === 1 ? ' needs' : ' need') + ' attention', 'status-warning') : null
    ]),
    error ? ui.text(error, { role: 'alert', color: 'status-warning', wrap: true, size: 12 }) : null,
    messages[phase] ? ui.text(messages[phase], {
      size: 12, wrap: true, color: failed ? 'status-warning' : 'text-weak', py: 6
    }) : null,
    failed ? ui.button({ text: 'Retry', size: 'small', onPress: view.Handler(model.refresh) }) : null,
    rows.length ? ui.virtualList({
      key: model.key, w: 'full', grow: 1, minH: 0, count: rows.length, estimatedRowHeight: 125,
      version, rowKey: i => rows[i].id, scrollToIndex: model.scrollToIndex,
      onVisibleRows: view.Handler(e => { if (rows[e.first]) family.sidebarId = rows[e.first].id }),
      renderRow: i => assignment(view, props, model, rows[i])
    }) : null
  ])
}

module.exports = { render }
