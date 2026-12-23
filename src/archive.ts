import { appendFile, readFile } from 'node:fs/promises'
import { deepStrictEqual, ok } from 'node:assert/strict'
import { createKitchen, scenarios } from './kitchen.ts'
import { options, type Model } from './ollama.ts'
import { hint, maxCalls, modes, observe, parseCall, score, system, task, tools } from './protocol.ts'
import { schedule, type Plan } from './series.ts'
import type { Run, RunConfig, Usage } from './agent.ts'

export const protocol = {
  format: 'pierogi-504/v1', system, task, tools, maxCalls, hint, options, think: false,
}
export type Header = {
  protocol: typeof protocol
  plan: Plan
  ollama: { version: string; models: Model[] }
  started: string
}

function checkUsage(data: Usage) {
  const { input, output, ms } = data
  deepStrictEqual(data, { input, output, ms })
  ok([input, output, ms].every(n => Number.isSafeInteger(n) && n >= 0), 'Invalid usage')
}

// Replaying recorded calls is deterministic. Sampling the model again isn't.
// Verify every observable reply as well as the private orders and final score.
export function verifyRun(run: Run, expected: RunConfig) {
  const { model, scenario, mode, seed, steps, rejected, state, grade, stop } = run
  deepStrictEqual({ model, scenario, mode, seed }, expected, 'Unexpected run or trial order')
  const kitchen = createKitchen(scenario)
  ok(steps.length + Number(!!rejected) <= maxCalls, 'Step budget exceeded')
  for (const [i, step] of steps.entries()) {
    const call = parseCall(step.call)
    ok(call && (call.name !== 'finish' || i === steps.length - 1), `Invalid call at turn ${i + 1}`)
    const reply = observe(kitchen.execute(call), mode)
    checkUsage(step.usage)
    deepStrictEqual(step, { call, reply, usage: step.usage })
  }
  deepStrictEqual(state, kitchen.snapshot(), 'Order ledger mismatch')
  deepStrictEqual(grade, score(state, steps), 'Score mismatch')
  if (rejected) {
    checkUsage(rejected)
    ok(state.receipt === null && ['no-call', 'multiple-calls', 'invalid-call'].includes(stop))
  } else {
    ok(state.receipt !== null ? stop === 'finish' : steps.length === maxCalls && stop === 'limit')
  }
  deepStrictEqual(run, { ...expected, steps, stop, ...(rejected && { rejected }), state, grade })
}

export async function readArchive(file: string, plan?: Plan, partial = false) {
  const text = await readFile(file, 'utf8')
  // An empty final line terminates a record. Reject extra blank lines instead
  // of turning them into a broken mid-file record when resuming.
  const lines = text.split('\n')
  if (lines.at(-1) === '') lines.pop()
  const header = JSON.parse(lines.shift()!) as Header
  deepStrictEqual(header.protocol, protocol, 'Protocol differs from this build')
  if (plan) deepStrictEqual(header.plan, plan, 'Study plan mismatch')
  const study = header.plan
  const { started, ollama } = header
  ok(typeof started === 'string' && Number.isFinite(Date.parse(started)), 'Invalid start date')
  const printable = (s: string) => typeof s === 'string' && /^[!-~]{1,512}$/.test(s)
  ok(printable(ollama.version), 'Invalid Ollama version')
  for (const { name, digest } of ollama.models) {
    ok(printable(name) && printable(digest), 'Invalid model inventory')
  }
  ok(Number.isInteger(study.trials) && study.trials >= 1 && study.trials <= 100)
  ok(Number.isSafeInteger(study.seed) && study.seed >= 0 && study.seed <= 2_000_000_000)
  ok(study.models.length > 0 && study.models.length <= 100)
  for (const list of [study.models, study.scenarios, study.modes]) {
    ok(Array.isArray(list) && list.length > 0 && new Set<string>(list).size === list.length)
  }
  ok(study.scenarios.every(s => scenarios.includes(s)) && study.modes.every(m => modes.includes(m)))
  deepStrictEqual(header.ollama.models.map(model => model.name), header.plan.models)
  const { models, scenarios: cases, modes: variants, trials, seed } = study
  deepStrictEqual(header, {
    protocol, started, plan: { models, scenarios: cases, modes: variants, trials, seed },
    ollama: { version: ollama.version, models: ollama.models.map(({ name, digest }) => ({ name, digest })) },
  }, 'Unexpected archive header fields')
  const jobs = schedule(header.plan)
  ok(lines.length <= jobs.length && (partial || lines.length === jobs.length),
    `Expected ${jobs.length} trials, found ${lines.length}`)
  const runs = lines.map((line, i) => {
    try {
      const run = JSON.parse(line) as Run
      verifyRun(run, jobs[i]!)
      return run
    } catch (error) {
      throw new Error(`Invalid run on line ${i + 2}. If the last write was interrupted, copy the complete lines to a new file before resuming.`, { cause: error })
    }
  })
  return { header, runs, terminated: text.endsWith('\n') }
}

export async function resumeArchive(file: string, plan: Plan, local: Header['ollama']) {
  const archive = await readArchive(file, plan, true)
  deepStrictEqual(local, archive.header.ollama, 'Model weights or Ollama version changed.')
  if (!archive.terminated) await appendFile(file, '\n')
  return archive.runs
}
