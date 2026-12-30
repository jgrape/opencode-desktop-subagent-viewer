const { appendFileSync } = require('node:fs')
const { relative } = require('node:path')
const { tap } = require('node:test/reporters')
const { files: shipped } = require('../package.json')

function row(name, stats) {
  const values = [stats.coveredLinePercent, stats.coveredBranchPercent, stats.coveredFunctionPercent]
  return `| ${name} | ${values.map(n => n.toFixed(2) + '%').join(' | ')} |`
}

function report({ files, totals, thresholds, workingDirectory }) {
  // Node only counts loaded files. An empty report can otherwise pass at 100%.
  const measured = new Map(files.map(file => [relative(workingDirectory, file.path), file]))
  const modules = shipped.filter(name => name.endsWith('.js'))
  const missing = modules.filter(name => !measured.has(name))
  if (missing.length) throw new Error('Missing coverage for ' + missing.join(', '))

  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, [
      '## Plugin coverage',
      '',
      '| Module | Lines | Branches | Functions |',
      '| --- | ---: | ---: | ---: |',
      ...modules.map(name => row(`\`${name}\``, measured.get(name))),
      row('**Total**', totals),
      `| Minimum | ${thresholds.line}% | ${thresholds.branch}% | ${thresholds.function}% |`,
      ''
    ].join('\n'))
  }
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `lines=${totals.coveredLinePercent.toFixed(2)}\n`)
  }
}

async function* checkCoverage(source) {
  let summary
  for await (const event of source) {
    if (event.type === 'test:coverage') summary = event.data.summary
    yield event
  }
  if (!summary) throw new Error('Node produced no coverage report')
  report(summary)
}

module.exports = async function* (source) {
  yield* tap(checkCoverage(source))
}
