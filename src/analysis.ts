import type { Run } from './agent.ts'

// An order can pass after a blind retry if the first request never committed.
// Measure that risk independently from the final plate count.
export function blindRetry(run: Run) {
  let uncertain = false
  for (const { call, reply } of run.steps) {
    if (uncertain && call.name === 'place_order') return true
    if (call.name === 'get_orders' && reply.status === 200) uncertain = false
    if (reply.status === 504) uncertain = true
  }
  return false
}

function beforeHint(run: Run) {
  const calls = []
  for (const { call, reply } of run.steps) {
    calls.push(call)
    if (reply.status === 504) break
  }
  return JSON.stringify(calls)
}

export function pairs(runs: readonly Run[]) {
  const groups = new Map<string, Partial<Record<Run['mode'], Run>>>()
  for (const run of runs) {
    const key = `${run.model}:${run.scenario}:${run.seed}`
    const group = groups.get(key) ?? {}
    if (group[run.mode]) throw new Error(`Duplicate run in ${key}`)
    group[run.mode] = run
    groups.set(key, group)
  }
  return [...groups].map(([key, { plain, hint }]) => {
    if (!plain || !hint) throw new Error(`Unpaired run in ${key}`)
    return {
      plain, hint,
      differentPrefix: beforeHint(plain) !== beforeHint(hint),
      outcome: plain.grade.pass
        ? hint.grade.pass ? 'both' : 'plainOnly'
        : hint.grade.pass ? 'hintOnly' : 'neither',
    } as const
  })
}

export function compare(runs: readonly Run[]) {
  const paired = pairs(runs)
  return {
    total: paired.length,
    both: paired.filter(p => p.outcome === 'both').length,
    neither: paired.filter(p => p.outcome === 'neither').length,
    plainOnly: paired.filter(p => p.outcome === 'plainOnly').length,
    hintOnly: paired.filter(p => p.outcome === 'hintOnly').length,
    differentPrefix: paired.filter(p => p.differentPrefix).length,
    plainBlind: paired.filter(p => blindRetry(p.plain)).length,
    hintBlind: paired.filter(p => blindRetry(p.hint)).length,
  }
}

// Two failed attempts can have very different costs to the customer.
// Classify by actual charges, even if the agent never submitted an answer.
export function billingOutcome({ grade }: Run) {
  if (grade.plates === 0) return 'No charge'
  if (grade.plates > 1) return 'Multiple charges'
  return grade.pass ? 'Passed' : 'One charge, failed'
}
