import { appendFile, mkdir, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { parseArgs } from 'node:util'
import { runAgent, usageFor, type Run } from './agent.ts'
import { protocol, resumeArchive, verifyRun, type Header } from './archive.ts'
import { scenarios } from './kitchen.ts'
import { inventory, ollama, warm } from './ollama.ts'
import { modes } from './protocol.ts'
import { christmas, report, schedule, type Plan } from './series.ts'

const help = `Pierogi 504 · run a local tool-calling benchmark with Ollama

npm run bench -- --model <tag> [options]
  --scenario <name>   ${scenarios.join(', ')} (default after-busy), or all
  --mode <name>       plain (default), hint or both
  --seed <number>     sampling seed for the first selected scenario (default 2412)
  --trials <number>   repeats per cell (default 1, max 100)
  --study             use all four models and the published Christmas plan
  --out <file.jsonl>  write an auditable archive, refusing to overwrite
  --resume            continue the same --out archive after an interruption
  --help              show these options

Only local Ollama tags with native tools are supported. No model is downloaded.`

function number(value: string | undefined, fallback: number, min: number, max: number) {
  if (value === undefined) return fallback
  const n = Number(value)
  if (!/^\d+$/.test(value) || !Number.isInteger(n) || n < min || n > max) throw new Error(`Expected an integer in [${min},${max}]`)
  return n
}

function select<T extends string>(value: string, names: readonly T[], all: string): T[] {
  if (value === all) return [...names]
  const match = names.find(option => option === value)
  if (!match) throw new Error(`Choose ${[...names, all].join(', ')}`)
  return [match]
}

async function main() {
  const { values: flags } = parseArgs({ options: {
    help: { type: 'boolean', short: 'h' }, model: { type: 'string' },
    study: { type: 'boolean' }, scenario: { type: 'string' }, mode: { type: 'string' },
    trials: { type: 'string' }, seed: { type: 'string' }, out: { type: 'string' }, resume: { type: 'boolean' },
  } })
  if (flags.help) return console.log(help)
  if (flags.resume && !flags.out) throw new Error('--resume requires --out')
  if (flags.study && [flags.model, flags.scenario, flags.trials, flags.mode, flags.seed].some(v => v !== undefined)) {
    throw new Error('The published --study has fixed model, scenario, trial, mode and seed choices.')
  }
  const plan: Plan = flags.study ? christmas : {
    models: [flags.model ?? christmas.models[0]!],
    scenarios: select(flags.scenario ?? 'after-busy', scenarios, 'all'),
    modes: select(flags.mode ?? 'plain', modes, 'both'),
    seed: number(flags.seed, christmas.seed, 0, 2_000_000_000),
    trials: number(flags.trials, 1, 1, 100),
  }
  const jobs = schedule(plan)
  const local = await inventory(plan.models)
  let runs: Run[] = []
  if (flags.out) {
    if (flags.resume) {
      runs = await resumeArchive(flags.out, plan, local)
    } else {
      const header: Header = { protocol, plan, ollama: local, started: new Date().toISOString() }
      await mkdir(dirname(flags.out), { recursive: true })
      await writeFile(flags.out, JSON.stringify(header) + '\n', { flag: 'wx' })
    }
  }

  console.log(`Pierogi 504  ·  Ollama ${local.version}  ·  ${jobs.length} orders  ·  ${runs.length} saved`)
  let active: string | undefined
  for (const job of jobs.slice(runs.length)) {
    if (job.model !== active) {
      active = job.model
      await warm(active)
    }
    const result = await runAgent(job, ollama(active))
    verifyRun(result, job)
    if (flags.out) await appendFile(flags.out, JSON.stringify(result) + '\n')
    runs.push(result)
    const { grade } = result
    console.log(`[${runs.length}/${jobs.length}] ${job.model} ${job.scenario} ${job.mode} ${job.seed}: ` +
      `${grade.pass ? 'PASS' : 'FAIL'} · ${grade.plates} plate(s) · ${grade.spent} zł · ${usageFor(result).ms} ms · ${result.stop}`)
    if (jobs.length <= 2) {
      for (const { call, reply } of result.steps) console.log(`  ${call.name} ${JSON.stringify(call.args)} → ${reply.status} ${JSON.stringify(reply.body)}`)
    }
  }
  console.table(report(runs))
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : 'Benchmark interrupted')
  if (error?.cause?.code === 'ECONNREFUSED') console.error('Start Ollama on 127.0.0.1:11434 first.')
  process.exitCode = 1
})
