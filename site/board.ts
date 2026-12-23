import type { Run } from '../src/agent.ts'
import { blindRetry, compare } from '../src/analysis.ts'
import { scenarios } from '../src/kitchen.ts'
import { hint, task, type Mode } from '../src/protocol.ts'
import { summary } from '../src/series.ts'
import { byId, escape, icon, labels, modelName, number, seconds, verdict } from './ui.ts'

// Find two illustrative runs with the same decisions through a failed lookup.
// The scenario and seed differ here; these are not a matched hint pair.
function showExample(runs: Run[]) {
  const retries = runs.filter(r => r.mode === 'hint' && blindRetry(r) &&
    r.steps.some((step, i) => step.reply.status === 503 && r.steps[i + 1]?.call.name === 'place_order'))
  const lucky = retries.find(r => r.scenario === 'before-busy' && r.grade.pass)
  const twice = retries.find(r => r.scenario === 'after-busy' && r.model === lucky?.model && r.grade.plates === 2)
  if (!lucky || !twice) return
  const link = (r: Run) => {
    const id = number(runs.indexOf(r))
    return `<a href="#run-${id}">${r.grade.spent} zł in #${id}</a>`
  }
  const example = byId('example')
  const doubles = runs.filter(r => r.mode === 'hint' && r.grade.duplicates > 0)
  const after503 = doubles.filter(r => retries.includes(r)).length
  example.innerHTML = `${escape(modelName(lucky.model))} got a 504, then a 503, and placed another order.
    That cost ${link(lucky)} and ${link(twice)}. In ${after503} of ${doubles.length} runs with a hint and a duplicate charge,
    the agent ordered again immediately after a failed lookup.`
  example.hidden = false
}

export function leaderboard(runs: Run[], watch: (run: Run) => void) {
  const models = [...new Set(runs.map(r => r.model))]
  const plain = byId('plain-board')
  const withHint = byId('hint-board')
  const timeoutPairs = runs.filter(r => r.scenario !== 'smooth')
  const original = summary(timeoutPairs.filter(r => r.mode === 'plain'))
  const hinted = summary(timeoutPairs.filter(r => r.mode === 'hint'))
  const comparison = compare(timeoutPairs)
  byId('task-copy').textContent = task
  byId('hint-copy').textContent = hint
  const metric = (name: string, a: number, b: number) => `<div><dt>${name}</dt>
    <dd><span class="sr">Original: </span>${a}<span aria-hidden="true"> → </span><span class="sr"> With hint: </span><b>${b}</b></dd></div>`
  byId('outcome').innerHTML =
    metric('Passed', original.passed, hinted.passed) +
    metric('Duplicate orders', original.doubled, hinted.doubled) +
    metric('Blind retries', comparison.plainBlind, comparison.hintBlind)
  byId('paired').innerHTML = `<b>Original → with hint, ${comparison.total} timeout runs each.</b>
    ${comparison.hintOnly} pairs passed only with the hint and ${comparison.plainOnly} only without it.
    A blind retry means ordering again before a successful lookup.`
  showExample(runs)

  function draw(mode: Mode) {
    plain.setAttribute('aria-pressed', String(mode === 'plain'))
    withHint.setAttribute('aria-pressed', String(mode === 'hint'))
    const rows = models.map(model => {
      const trials = runs.filter(r => r.model === model && r.mode === mode)
      return { model, trials, ...summary(trials) }
    }).sort((a, b) => b.passed - a.passed || a.doubled - b.doubled || a.calls - b.calls)
    byId('board-info').textContent = `${runs.length} runs across five scenarios. Each model made ${rows[0]!.total} attempts per version. A duplicate means more than one charge.`
    const table = byId('rankings')
    table.innerHTML = rows.map(({ model, passed, total, doubled, calls, medianMs }, index) => `
      <tr>
        <th scope="row"><span class="rank">${String(index + 1).padStart(2, '0')}</span>${escape(modelName(model))}</th>
        <td><div class="accuracy"><span class="meter" style="--success:${passed / total * 100}%"></span>${passed}/${total}</div></td>
        <td>${doubled}</td>
        <td class="extra">${(calls / total).toFixed(1)}</td><td class="extra">${seconds(medianMs)}</td>
        <td><button class="table-play" type="button" aria-label="Watch ${escape(modelName(model))}">${icon('play')}</button></td>
      </tr>`).join('')
    table.querySelectorAll<HTMLButtonElement>('.table-play').forEach((btn, i) => {
      btn.onclick = () => {
        const trials = rows[i]!.trials
        watch(trials.find(t => t.scenario === 'after-busy') ?? trials[0]!)
      }
    })
    byId('all-label').textContent = `Explore all ${runs.length / 2} runs · ${mode === 'plain' ? 'Original 504' : 'With hint'}`
    const matrix = byId('matrix')
    matrix.innerHTML = rows.map(({ model, trials }) => {
      const groups = scenarios.map(scenario => {
        const cells = trials.filter(run => run.scenario === scenario).sort((a, b) => a.seed - b.seed)
          .map((run, i) => {
            const label = escape(`${modelName(model)}, ${labels[scenario]}, trial ${i + 1}: ${verdict(run)}`)
            const mark = run.grade.pass ? 'win' : run.grade.duplicates ? 'double' : 'miss'
            return `<button type="button" aria-label="${label}" title="${label}" data-run="${runs.indexOf(run)}"><i class="mark ${mark}"></i></button>`
          })
        return `<div class="cell-row"><span>${labels[scenario]}</span><div>${cells.join('')}</div></div>`
      }).join('')
      return `<div><h3>${escape(modelName(model))}</h3>${groups}</div>`
    }).join('')
    matrix.querySelectorAll<HTMLButtonElement>('button').forEach(btn => {
      btn.onclick = () => watch(runs[Number(btn.dataset.run)]!)
    })
  }
  draw('plain')
  plain.onclick = () => draw('plain')
  withHint.onclick = () => draw('hint')
}
