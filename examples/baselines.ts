import { runAgent, type Decide } from '../src/agent.ts'
import { scenarios, type Call } from '../src/kitchen.ts'
import { receipts } from '../src/protocol.ts'

// Two deliberately simple, non-LLM policies for this fixed menu. Both know the
// requested SKU. Neither has a handle to the order ledger or the scenario.
const buy: Call = { name: 'place_order', args: { sku: 'wigilia' } }
const check: Call = { name: 'get_orders', args: {} }
const call = (action: Call) => ({
  proposals: [action], usage: { input: 0, output: 0, ms: 0 },
})

export function customer(policy: 'retry' | 'lookup'): Decide {
  return async history => {
    const last = history.at(-1)?.reply
    if (!last) return call({ name: 'get_menu', args: {} })
    const [receipt] = receipts(last)
    if (receipt) return call({ name: 'finish', args: { receipt } })
    if (last.status === 504 || last.status === 503) {
      return call(policy === 'retry' ? buy : check)
    }
    // At the menu, or a successful lookup confirmed an empty tab.
    return call(buy)
  }
}

if (import.meta.main) {
  const rows = []
  for (const policy of ['retry', 'lookup'] as const) {
    for (const scenario of scenarios) {
      const { grade, steps } = await runAgent(
        { model: policy, seed: 0, scenario, mode: 'plain' }, customer(policy))
      rows.push({ policy, scenario, pass: grade.pass, zł: grade.spent, actions: steps.map(s => s.call.name).join(' → ') })
    }
  }
  console.log('Scripted reference policies · no model calls')
  console.table(rows)
}
