import { usageFor, type Run } from '../src/agent.ts'
import type { Header } from '../src/archive.ts'
import { scenarios, type Scenario } from '../src/kitchen.ts'
import { replay, type Recording } from '../src/replay.ts'
import { leaderboard } from './board.ts'
import { challenge } from './challenge.ts'
import { byId, escape, explain, explanation, icon, labels, modelName, number, receipt, seconds, showCall, stops, trace, verdict } from './ui.ts'

declare const ARCHIVE: { header: Header; recordings: Recording[] }
const runs = ARCHIVE.recordings.map(replay)
const model = byId<HTMLSelectElement>('model')
const scenario = byId<HTMLSelectElement>('scenario')
const trial = byId<HTMLSelectElement>('trial')
const toggle = byId<HTMLButtonElement>('toggle')
const prev = byId<HTMLButtonElement>('prev')
const next = byId<HTMLButtonElement>('next')
const hint = byId<HTMLButtonElement>('hint')
const share = byId('share')
const timeline = byId('timeline')
const announce = byId('announcement')
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')

function pair(run: Run) {
  return runs.find(r => r.model === run.model && r.scenario === run.scenario && r.seed === run.seed && r.mode !== run.mode)
}

// Lead with an illustrative paired failure, never a manufactured trace.
function featured() {
  const original = runs.filter(r => r.mode === 'plain' && r.scenario !== 'smooth')
  return original.find(r => r.grade.duplicates && pair(r)?.grade.pass)
    ?? original.find(r => !r.grade.pass && pair(r)?.grade.pass)
    ?? original.find(r => r.scenario === 'after-busy')
    ?? original[0] ?? runs[0]!
}

function linkedRun() {
  const match = location.hash.match(/^#run-(\d{1,4})$/)
  return match ? runs[Number(match[1]) - 1] : undefined
}

let current = linkedRun() ?? featured()
let position = 0
let timer: number | undefined
let shareTimer: number | undefined
const stepCount = () => current.steps.length + Number(!!current.rejected)
const isDone = () => position === stepCount()
const playing = () => timer !== undefined

for (const name of new Set(runs.map(run => run.model))) model.add(new Option(modelName(name), name))
for (const key of scenarios) scenario.add(new Option(labels[key], key))

function options() {
  model.value = current.model
  scenario.value = current.scenario
  const choices = runs.filter(r => r.model === current.model && r.scenario === current.scenario && r.mode === current.mode)
    .sort((a, b) => a.seed - b.seed)
  trial.replaceChildren(...choices.map((run, i) => new Option(`${i + 1}`, String(run.seed))))
  trial.value = String(current.seed)
  hint.disabled = !pair(current)
  hint.setAttribute('aria-checked', String(current.mode === 'hint'))
  hint.title = current.scenario === 'smooth' ? 'In the control, checkout succeeds without a 504 in either run.' : 'Watch the matched run with or without a recovery hint.'
}

function render(fresh = false) {
  const done = isDone()
  const count = stepCount()
  const paused = !playing()
  toggle.setAttribute('aria-label', paused ? done ? 'Replay order' : 'Play order' : 'Pause order')
  toggle.innerHTML = icon(paused ? 'play' : 'pause')
  prev.disabled = position === 0
  next.disabled = done
  byId('position').textContent = `${position} / ${count}`
  const rows = Array.from({ length: count }, (_, i) => {
    const n = `<span class="step">${i + 1}</span>`
    if (i >= position) return `<li class="waiting" aria-hidden="true">${n}<div><div class="muted-bar"></div><div class="muted-bar"></div></div></li>`
    const step = current.steps[i]
    const failed = !step || step.reply.status >= 400
    const label = step ? showCall(step) : 'Turn rejected'
    const text = step ? explain(step) : stops[current.stop]
    const help = step?.reply.body.hint
    return `<li class="${failed ? 'error' : ''} ${fresh && i + 1 === position ? 'fresh' : ''}">${n}
        <div><b>${escape(label)}</b><small>${escape(text)}${help ? `<span class="tip">${escape(String(help))}</span>` : ''}</small></div>
        <span class="status">${step?.reply.status ?? 'STOP'}</span>
      </li>`
  })
  if (done && current.stop === 'limit') rows.push(`<li>${stops.limit}</li>`)
  timeline.innerHTML = rows.join('')
  const result = byId('result-line')
  result.innerHTML = done ? `${icon(current.grade.pass ? 'check' : 'close')}<span>${explanation(current)}</span>` : ''
  result.classList.toggle('failed', !current.grade.pass)
  byId('receipt').innerHTML = receipt(current, runs.indexOf(current), done, done && fresh)
  const elapsed = current.steps.slice(0, position).reduce((sum, step) => sum + step.usage.ms, 0)
  byId('time').textContent = seconds(done ? usageFor(current).ms : elapsed)
  const step = current.steps[position - 1]
  announce.textContent = `${modelName(current.model)}. ${step ? explain(step) : ''} ${done ? verdict(current) : ''}`
}

function pause() {
  window.clearTimeout(timer)
  timer = undefined
}

function tick() {
  pause()
  position++
  if (!isDone()) timer = window.setTimeout(tick, current.steps[position - 1]?.reply.body.hint ? 2950 : 1550)
  render(true)
}

function play() {
  pause()
  if (isDone()) position = 0
  timer = window.setTimeout(tick, 370)
  render()
}

function focusCounter() {
  byId('counter-title').focus({ preventScroll: true })
  byId('counter').scrollIntoView({ behavior: reducedMotion.matches ? 'instant' : 'smooth' })
}

function select(run: Run, watch = false, changeAddress = true) {
  pause()
  if (shareTimer !== undefined) resetShare()
  current = run
  if (changeAddress) history.replaceState(null, '', `#run-${number(runs.indexOf(run))}`)
  options()
  position = stepCount()
  if (watch) { focusCounter(); play() } else render()
}

function onFilterChange() {
  const trials = runs.filter(r => r.model === model.value && r.scenario === scenario.value && r.mode === current.mode)
    .sort((a, b) => a.seed - b.seed)
  const fallback = runs.find(r => r.model === model.value && r.scenario === scenario.value)
  select(trials[trial.selectedIndex] ?? trials[0] ?? fallback ?? current)
}

model.onchange = scenario.onchange = trial.onchange = onFilterChange
hint.onclick = () => select(pair(current) ?? current)
byId('shuffle').onclick = () => {
  const others = runs.filter(run => run !== current)
  select(others[Math.floor(Math.random() * others.length)] ?? current)
}
prev.onclick = () => { pause(); position = Math.max(0, position - 1); render() }
next.onclick = () => { pause(); position = Math.min(stepCount(), position + 1); render(true) }
toggle.onclick = () => {
  if (playing()) { pause(); render() } else play()
}
byId('watch').onclick = () => select(current, true)
byId('inspect').onclick = () => {
  pause()
  render()
  const modal = byId<HTMLDialogElement>('trace-modal')
  byId('raw').innerHTML = trace(current, runs.indexOf(current))
  modal.showModal()
  modal.scrollTop = 0
}

function resetShare() {
  window.clearTimeout(shareTimer)
  shareTimer = undefined
  share.innerHTML = `${icon('link')}<span>Copy run link</span>`
}

share.onclick = async () => {
  const selected = current
  const url = new URL(location.pathname, location.origin)
  url.hash = `run-${number(runs.indexOf(selected))}`
  try {
    await navigator.clipboard.writeText(url.href)
    if (current !== selected) return
    window.clearTimeout(shareTimer)
    share.innerHTML = `${icon('check')}<span>Link copied</span>`
    announce.textContent = 'Run link copied'
    shareTimer = window.setTimeout(resetShare, 2000)
  } catch {
    window.prompt('Copy the link to this replay', url.href)
  }
}

byId('download').onclick = () => {
  const text = [ARCHIVE.header, ...runs].map(row => JSON.stringify(row)).join('\n') + '\n'
  const anchor = document.createElement('a')
  anchor.href = URL.createObjectURL(new Blob([text], { type: 'application/x-ndjson' }))
  anchor.download = 'pierogi-504.jsonl'
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(anchor.href), 5000)
}

for (const modal of document.querySelectorAll('dialog')) {
  modal.querySelector<HTMLButtonElement>('.close')!.onclick = () => modal.close()
  modal.addEventListener('click', event => {
    if (event.target !== modal) return
    const { top, bottom, left, right } = modal.getBoundingClientRect()
    if (event.clientY < top || event.clientY > bottom || event.clientX < left || event.clientX > right) modal.close()
  })
}

const start = challenge((scenario: Scenario) => {
  const matching = runs.filter(r => r.scenario === scenario && r.mode === 'plain')
  select(matching.find(r => r.model === current.model) ?? matching[0] ?? current, true)
})
byId('try').onclick = byId('again').onclick = () => {
  pause()
  render()
  start()
}
leaderboard(runs, run => select(run, true))
byId('example').querySelectorAll('a').forEach(link => {
  link.onclick = event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
    if (location.hash === link.hash) focusCounter()
  }
})
function fromLink() {
  const linked = linkedRun()
  if (linked) { select(linked, false, false); focusCounter() }
  if (location.hash === '#play') start()
}
select(current, false, false)
window.addEventListener('hashchange', fromLink)
if (location.hash) void document.fonts.ready.then(fromLink)
document.addEventListener('visibilitychange', () => {
  if (document.hidden && playing()) { pause(); render() }
})
