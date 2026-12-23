import { createKitchen, type KitchenState, type Scenario } from './kitchen.ts'
import { maxCalls, observe, parseCall, score, type Exchange, type Mode } from './protocol.ts'

export type Usage = { input: number; output: number; ms: number }
export type Turn = { proposals: unknown[]; usage: Usage }
export type Decide = (history: readonly Exchange[], seed: number) => Promise<Turn>
export type RunConfig = { model: string; scenario: Scenario; mode: Mode; seed: number }
export type Trace = Exchange & { usage: Usage }
export type Stop = 'finish' | 'limit' | 'no-call' | 'multiple-calls' | 'invalid-call'
export type Run = RunConfig & {
  steps: Trace[]
  stop: Stop
  rejected?: Usage
  state: KitchenState
  grade: ReturnType<typeof score>
}

// The policy gets public exchanges only. No scenario, private order state,
// mode, previous trials, or grading feedback crosses this boundary.
export async function runAgent(config: RunConfig, decide: Decide): Promise<Run> {
  const kitchen = createKitchen(config.scenario)
  const steps: Trace[] = []
  let stop: Stop = 'limit'
  let rejected: Usage | undefined
  for (let turn = 0; turn < maxCalls; turn++) {
    const history = steps.map(({ call, reply }) => ({ call, reply }))
    const { proposals, usage } = await decide(structuredClone(history), config.seed + turn)
    const call = parseCall(proposals[0])
    // Executing the first of several parallel writes would silently change
    // the model's decision. Stop *before* any ambiguous turn has side effects.
    if (!call || proposals.length !== 1) {
      rejected = usage
      stop = !proposals.length ? 'no-call' : proposals.length > 1 ? 'multiple-calls' : 'invalid-call'
      break
    }
    const reply = observe(kitchen.execute(call), config.mode)
    steps.push({ call, reply, usage })
    if (call.name === 'finish') {
      stop = 'finish'
      break
    }
  }
  const state = kitchen.snapshot()
  return { ...config, steps, stop, ...(rejected && { rejected }), state, grade: score(state, steps) }
}

export function usageFor(run: Run) {
  const calls = run.steps.map(step => step.usage)
  if (run.rejected) calls.push(run.rejected)
  return calls.reduce<Usage & { calls: number }>((total, cost) => ({
    input: total.input + cost.input,
    output: total.output + cost.output,
    ms: total.ms + cost.ms,
    calls: total.calls + 1,
  }), { input: 0, output: 0, ms: 0, calls: 0 })
}
