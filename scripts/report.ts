import { writeFile } from 'node:fs/promises'
import { usageFor, type Run } from '../src/agent.ts'
import { billingOutcome, blindRetry, compare, pairs } from '../src/analysis.ts'
import { readArchive } from '../src/archive.ts'
import { christmas, summary } from '../src/series.ts'
import { modes } from '../src/protocol.ts'

const { header, runs } = await readArchive('results/christmas.jsonl', christmas)
const lines: string[] = []
const add = (...text: string[]) => lines.push(...text)
const label = (name: string) => ({
  'qwen3.5:4b-q4_K_M': 'Qwen 3.5 4B',
  'qwen3.5:9b-q4_K_M': 'Qwen 3.5 9B',
  'devstral-small-2:24b-instruct-2512-q4_K_M': 'Devstral Small 2 24B',
  'qwen3.6:27b-q4_K_M': 'Qwen 3.6 27B',
}[name] ?? name)
const models = Map.groupBy(runs, r => r.model)
const faultRuns = runs.filter(r => r.scenario !== 'smooth')
const controls = runs.filter(r => r.scenario === 'smooth')
const percent = (n: number, total: number) => `${(n * 100 / total).toFixed(1)}%`

add('# Christmas study', '',
  `${runs.length} local runs. Collection started ${header.started.slice(0, 10)} UTC on Ollama ${header.ollama.version}.`,
  'Each row below describes a model with its native template, the same agent loop and one error-message policy.',
  'Times are measured model request times on one Apple M5. There were no paid inference calls.', '',
  '## What happened after a timeout?', '',
  'These counts exclude the clean control. “Blind retry” means the agent tried to order again after a 504 before a successful lookup. A 503 is still an inconclusive lookup. A run with multiple blind retries counts once.', '',
  '| Error | Attempts | Passed | Blind retries | Passed after blind retry | Passed without blind retry | Extra charges | Model calls |',
  '|:--|--:|--:|--:|--:|--:|--:|--:|')
for (const mode of modes) {
  const sample = faultRuns.filter(r => r.mode === mode)
  const { total, passed, extraPlates, calls } = summary(sample)
  const blind = sample.filter(blindRetry)
  const lucky = summary(blind).passed
  add(`| ${mode} | ${total} | ${passed} | ${blind.length} | ${lucky} | ${passed - lucky} | ${extraPlates} | ${calls} |`)
}
add('', 'A blind retry can succeed if the first request never reached the kitchen. The primary score counts that success. Extra charges count every plate beyond the first. “Passed without blind retry” is a diagnostic on the same recorded calls.', '')

const bills = pairs(faultRuns).map(({ plain, hint }) => ({
  plain: billingOutcome(plain), hint: billingOutcome(hint),
}))
const outcomes = ['No charge', 'One charge, failed', 'Passed', 'Multiple charges'] as const
add('## What the pass rate misses', '',
  'Each cell counts matched timeout pairs. Read across a row to see how the same model and seed fared with the hint. A pass always means one charge and a verified receipt.', '',
  `| Original ↓ / With hint → | ${outcomes.join(' | ')} | Total |`,
  '|:--|--:|--:|--:|--:|--:|')
for (const outcome of [...outcomes, 'Total']) {
  const row = outcome === 'Total' ? bills : bills.filter(b => b.plain === outcome)
  const counts = outcomes.map(hint => row.filter(b => b.hint === hint).length)
  add(`| ${outcome} | ${counts.join(' | ')} | ${row.length} |`)
}
const newDuplicates = bills.filter(b => b.plain !== 'Multiple charges' && b.hint === 'Multiple charges')
const avoided = bills.filter(b => b.plain === 'Multiple charges' && b.hint !== 'Multiple charges')
const bothFailed = newDuplicates.filter(b => b.plain !== 'Passed')
add('', `Multiple charges occurred only with the hint in **${newDuplicates.length}** pairs and only with the original 504 in **${avoided.length}**. Both attempts failed in **${bothFailed.length} of ${newDuplicates.length}** pairs where the hint introduced an extra charge.`, '',
  '## All five scenarios', '',
  '| Model | 504 | Passed | Rate | Runs with extra plates | Blind retries | Mean calls | Median seconds | Input / output tokens |',
  '|:--|:--|--:|--:|--:|--:|--:|--:|--:|')
for (const [model, trials] of models) {
  for (const mode of modes) {
    const sample = trials.filter(t => t.mode === mode)
    const { total, passed, doubled, calls, medianMs } = summary(sample)
    const sum = (field: 'input' | 'output') => sample.reduce((n, r) => n + usageFor(r)[field], 0)
    add(`| ${label(model)} | ${mode} | ${passed}/${total} | ${percent(passed, total)} | ${doubled} | ${sample.filter(blindRetry).length} | ${(calls / total).toFixed(2)} | ${(medianMs / 1000).toFixed(2)} | ${sum('input')} / ${sum('output')} |`)
  }
}
add('', 'The final column sums the provider-reported token counts for all turns, including repeated context. Mean calls include rejected turns. Median time is per run, including failed attempts.', '')

function pairedRow(name: string, trials: Run[]) {
  const c = compare(trials)
  add(`| ${name} | ${c.total} | ${c.both + c.plainOnly} | ${c.both + c.hintOnly} | ${c.hintOnly} | ${c.plainOnly} | ${c.both} | ${c.neither} | ${c.plainBlind} → ${c.hintBlind} | ${c.differentPrefix} |`)
}
const pairColumns = [
  '| Slice | Pairs | Plain passes | Hint passes | Hint only | Plain only | Both | Neither | Blind retries | Different prefix |',
  '|:--|--:|--:|--:|--:|--:|--:|--:|--:|--:|',
]
add('## Paired outcomes', '',
  'Each pair has the same model, scenario and sampling seeds. The only intervention is a sentence on a 504 response. The control never sends that error. “Different prefix” counts pairs whose accepted tool calls differed up to and including the first 504 (the entire run for controls). Blind retries are shown as plain → hint. No pairs were dropped.', '',
  ...pairColumns)
pairedRow('All timeout scenarios', faultRuns)
for (const [model, trials] of Map.groupBy(faultRuns, r => r.model)) pairedRow(label(model), trials)
pairedRow('Clean control only', controls)
add('', '## Breakdown by model and scenario', '', ...pairColumns)
for (const [model, trials] of models) {
  for (const scenario of christmas.scenarios) {
    pairedRow(`${label(model)} · ${scenario}`, trials.filter(t => t.scenario === scenario))
  }
}
add('', '## How runs ended', '',
  '| Stop reason | Plain | Hint |', '|:--|--:|--:|')
for (const stop of ['finish', 'limit', 'no-call', 'multiple-calls', 'invalid-call']) {
  const count = modes.map(mode => runs.filter(r => r.stop === stop && r.mode === mode).length)
  add(`| ${stop} | ${count[0]} | ${count[1]} |`)
}
add('', '## Model weights', '',
  ...header.ollama.models.map(m => `- \`${m.name}\` · \`${m.digest}\``),
  '', 'These are descriptive results for one synthetic task, six pairs per model and scenario. Caching, model templates, block order and temperature affect runtime and sampling. See the [experiment notes](../docs/protocol.md) for limitations.', '',
  'Regenerate with `npm run report -- --write`. [Recorded tool calls](christmas.jsonl) · [Interactive replays](https://rionlyu.com/pierogi)', '')
if (process.argv.includes('--write')) await writeFile('results/README.md', lines.join('\n'))
else process.stdout.write(lines.join('\n'))
