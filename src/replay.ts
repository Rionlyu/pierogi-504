import type { Run, RunConfig, Stop, Usage } from './agent.ts'
import { createKitchen, type Call } from './kitchen.ts'
import { observe, score } from './protocol.ts'

// Keep the site export small. Calls and measured usage are the only parts of a
// run that the public simulator cannot reconstruct. The build rechecks every
// expanded run against its source record before publishing.
export type Recording = RunConfig & {
  actions: [Call, Usage][]
  stop: Stop
  rejected?: Usage
}

export function compact({ model, scenario, mode, seed, steps, stop, rejected }: Run): Recording {
  return {
    model, scenario, mode, seed,
    actions: steps.map(({ call, usage }) => [call, usage]),
    stop, ...(rejected && { rejected }),
  }
}

export function replay(recording: Recording): Run {
  const { actions, ...config } = recording
  const kitchen = createKitchen(config.scenario)
  const steps = actions.map(([call, usage]) => ({
    call, reply: observe(kitchen.execute(call), config.mode), usage,
  }))
  const state = kitchen.snapshot()
  return { ...config, steps, state, grade: score(state, steps) }
}
