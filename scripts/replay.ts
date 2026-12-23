import { usageFor, type Run } from '../src/agent.ts'
import { blindRetry, pairs } from '../src/analysis.ts'
import { readArchive } from '../src/archive.ts'
import { christmas } from '../src/series.ts'

// Keep this view independent of the model server and the website build.
const input = process.argv[2] ?? '021'
const { runs } = await readArchive('results/christmas.jsonl', christmas)
const selected = runs[Number(input) - 1]
if (!/^[0-9]+$/.test(input) || !selected || process.argv.length > 3) {
  console.error(`Usage: npm run replay -- <run number, 1–${runs.length}>`)
  process.exit(2)
}
const pair = pairs(runs).find(p => p.plain === selected || p.hint === selected)!
const id = (run: Run) => String(runs.indexOf(run) + 1).padStart(3, '0')

function show(run: Run) {
  const { calls, ms, input, output } = usageFor(run)
  const { pass, plates, spent, verified } = run.grade
  console.log(`\n#${id(run)} · ${run.mode === 'plain' ? 'Original 504' : 'With hint'} · ${calls} calls · ${ms} ms · ${input} in / ${output} out`)
  for (const { call, reply } of run.steps) {
    const action = `${call.name}(${Object.values(call.args).map(v => JSON.stringify(v)).join(', ')})`
    const body = call.name === 'get_menu' ? `${reply.body.menu?.length} plates on menu` : JSON.stringify(reply.body)
    console.log(`  ${action.padEnd(24)} → ${reply.status}  ${body}`)
  }
  if (run.stop !== 'finish') console.log(`  Stopped: ${run.stop}`)
  console.log(`  ${pass ? 'PASS' : 'FAIL'} · ${plates} plate(s) · ${spent} zł · receipt ${verified ? 'seen' : 'unverified'}${blindRetry(run) ? ' · blind retry' : ''}`)
}

console.log(`${selected.model} · ${selected.scenario} · seed ${selected.seed}`)
show(pair.plain)
show(pair.hint)
console.log(`\nhttps://rionlyu.com/pierogi#run-${id(selected)}`)
