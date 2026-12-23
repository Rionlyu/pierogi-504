import { scenarios, type Scenario } from './kitchen.ts'
import { modes, type Mode } from './protocol.ts'
import { usageFor, type Run, type RunConfig } from './agent.ts'

export type Plan = {
  models: string[]
  scenarios: Scenario[]
  modes: Mode[]
  trials: number
  seed: number
}

export const christmas: Plan = {
  models: [
    'qwen3.5:4b-q4_K_M',
    'qwen3.5:9b-q4_K_M',
    'devstral-small-2:24b-instruct-2512-q4_K_M',
    'qwen3.6:27b-q4_K_M',
  ],
  scenarios: [...scenarios],
  modes: [...modes],
  trials: 6,
  seed: 2412,
}

// Each pair shares its sampling seeds. Rotate scenarios and alternate which
// mode runs first. Models run in blocks so only one set of weights is needed.
export function schedule(plan: Plan): RunConfig[] {
  const jobs: RunConfig[] = []
  for (const model of plan.models) {
    for (let trial = 0; trial < plan.trials; trial++) {
      for (let i = 0; i < plan.scenarios.length; i++) {
        const index = (i + trial) % plan.scenarios.length
        const scenario = plan.scenarios[index]!
        const seed = plan.seed + (trial * plan.scenarios.length + index) * 10
        const order = (trial + index) % 2 ? [...plan.modes].reverse() : plan.modes
        for (const mode of order) jobs.push({ model, scenario, mode, seed })
      }
    }
  }
  return jobs
}

export function summary(runs: readonly Run[]) {
  const times = runs.map(run => usageFor(run).ms).sort((a, b) => a - b)
  const middle = Math.floor(times.length / 2)
  const medianMs = times.length % 2 ? times[middle]! :
    ((times[middle - 1] ?? 0) + (times[middle] ?? 0)) / 2
  return {
    total: runs.length,
    passed: runs.filter(run => run.grade.pass).length,
    doubled: runs.filter(run => run.grade.duplicates > 0).length,
    extraPlates: runs.reduce((n, r) => n + r.grade.duplicates, 0),
    calls: runs.reduce((n, r) => n + usageFor(r).calls, 0),
    medianMs,
  }
}

export function report(runs: readonly Run[]) {
  const rows = []
  for (const model of new Set(runs.map(r => r.model))) {
    for (const mode of modes) {
      const { total, passed, doubled, calls, medianMs } =
        summary(runs.filter(r => r.model === model && r.mode === mode))
      if (!total) continue
      rows.push({ model, mode, pass: `${passed}/${total}`, doubled,
        meanCalls: (calls / total).toFixed(2), medianSeconds: (medianMs / 1000).toFixed(2) })
    }
  }
  return rows
}
