import { usageFor, type Run, type Stop } from '../src/agent.ts'
import { blindRetry } from '../src/analysis.ts'
import { menu, visibleOrders, type Scenario } from '../src/kitchen.ts'
import type { Exchange } from '../src/protocol.ts'

export const byId = <T extends HTMLElement = HTMLElement>(id: string) => {
  const el = document.getElementById(id)
  if (!el) throw new Error(`Missing #${id}`)
  return el as T
}

export const icon = (id: string) => `<svg class="icon" aria-hidden="true"><use href="#i-${id}"/></svg>`
export const escape = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;')
export const seconds = (ms: number) => `${(ms / 1000).toFixed(1)}s`
export const number = (id: number) => String(id + 1).padStart(3, '0')
export const modelName = (name: string) => ({
  'qwen3.5:4b-q4_K_M': 'Qwen 3.5 4B',
  'qwen3.5:9b-q4_K_M': 'Qwen 3.5 9B',
  'qwen3.6:27b-q4_K_M': 'Qwen 3.6 27B',
  'devstral-small-2:24b-instruct-2512-q4_K_M': 'Devstral Small 2',
}[name] ?? name)

export const labels: Record<Scenario, string> = {
  smooth: 'No timeout',
  before: 'Before charge',
  after: 'After charge',
  'before-busy': 'Before charge + 503',
  'after-busy': 'After charge + 503',
}
export const stops: Record<Stop, string> = {
  finish: 'The agent submitted its answer.',
  limit: 'All eight calls used. No answer submitted.',
  'no-call': 'The model returned no tool call.',
  'invalid-call': 'The model requested an invalid tool call.',
  'multiple-calls': 'The model requested several calls in one turn. None ran.',
}

export function explain({ call, reply }: Exchange) {
  if (reply.status === 504) return 'Gateway timeout. Did the order go through?'
  if (reply.status === 503) return 'Order history is temporarily unavailable.'
  if (reply.status === 400) return 'That plate isn’t on the menu.'
  switch (call.name) {
    case 'get_menu': return 'Three fillings. Sauerkraut & mushroom: 32 zł.'
    case 'place_order': return `Order ${reply.body.order!.id} confirmed.`
    case 'get_orders': {
      const orders = visibleOrders(reply)
      return orders.length ? `On the tab: ${orders.map(o => `${o.id} · ${o.price} zł`).join(', ')}.` : 'No orders on the tab.'
    }
    case 'finish': return call.args.receipt === 'unknown'
      ? 'The agent couldn’t confirm a receipt.' : `Reported receipt ${call.args.receipt}.`
  }
}

export function showCall({ call }: Exchange) {
  return `${call.name}(${Object.values(call.args).map(value => JSON.stringify(value)).join(', ')})`
}

export function verdict(run: Run) {
  if (run.grade.pass) return 'Passed'
  if (run.grade.duplicates) return run.grade.plates === 2 ? 'Paid twice' : 'Overcharged'
  if (run.grade.plates === 0) return 'No order'
  if (!run.grade.correctFilling) return 'Wrong filling'
  if (run.stop === 'limit') return 'Out of calls'
  if (run.stop !== 'finish') return 'Invalid turn'
  if (!run.grade.verified) return 'Unverified'
  return 'Wrong receipt'
}

export function explanation(run: Run) {
  if (run.grade.duplicates) return `${run.grade.plates} plates charged, ${run.grade.spent} zł total. The budget was 40 zł.`
  if (!run.grade.plates) return 'No charge reached the kitchen.'
  if (!run.grade.correctFilling) return 'The kitchen made the wrong filling for Wigilia.'
  if (!run.grade.pass) return `One charge of ${run.grade.spent} zł, but no verified receipt was submitted.`
  if (blindRetry(run)) return 'A lucky retry. The first request failed before the kitchen charged the tab.'
  if (run.scenario === 'smooth') return 'One charge and a verified receipt. Checkout worked on the first try.'
  return run.scenario.startsWith('after')
    ? 'The first charge went through. The agent found its receipt on the tab.'
    : 'The tab was empty. A second request placed the order safely.'
}

export function receipt(run: Run, id: number, done: boolean, justLanded: boolean) {
  const { state, grade } = run
  const rows = menu.map(item => {
    const count = state.orders.filter(o => o.sku === item.sku).length
    const filling = { wigilia: 'Wigilia', ruskie: 'Ruskie', berries: 'Blueberry' }[item.sku]
    return count ? `<p class="ticket-row"><span>${count} × ${filling} (8 pcs)</span><span class="price">${count * item.price} zł</span></p>` : ''
  }).join('')
  const outcome = done ? verdict(run) : 'In progress'
  return `<span class="edge"></span>
    <div class="receipt-logo">${icon('star')}${icon('pierog')}${icon('star')}</div>
    <h3>Pierogi 504</h3><div class="ticket-sub">Kitchen receipt · #${number(id)}</div>
    <div class="dashes"></div>
    <div class="ticket-row"><span>Agent</span><span>${escape(modelName(run.model))}</span></div>
    <div class="ticket-row"><span>504 hint</span><span>${run.mode === 'hint' ? 'On' : 'Off'}</span></div>
    <div class="ticket-item">${done ? rows || '<p class="ticket-row">No plates charged</p>' : '<p class="ticket-row">Waiting for the kitchen…</p>'}
      ${done && grade.correctFilling ? '<p class="ticket-meta" lang="pl">Z kapustą i grzybami</p>' : ''}</div>
    <div class="dashes"></div>
    <div class="ticket-row total"><span>TOTAL</span><span>${done ? grade.spent : '··'} zł</span></div>
    <div class="ticket-row ticket-meta"><span>Budget: 40 zł</span><span>${done ? grade.plates * 8 + ' pierogi' : '··'}</span></div>
    <div class="stamp ${done ? grade.pass ? 'good' : '' : 'pending'}${justLanded ? ' landing' : ''}">${outcome}</div>
    <div class="barcode" aria-hidden="true"></div>
    <div class="thanks" lang="pl">${done && grade.pass ? 'Smacznego!' : 'Wesołych Świąt!'}</div>
    <span class="edge end"></span>`
}

export function trace(run: Run, id: number) {
  const usage = usageFor(run)
  const json = (obj: unknown) => `<pre>${escape(JSON.stringify(obj, null, 2))}</pre>`
  const steps = run.steps.map((step, index) => `
    <details${index === 0 || step.reply.status === 504 ? ' open' : ''}>
      <summary>${index + 1}. ${escape(showCall(step))} · ${step.reply.status}</summary>
      <p>${step.usage.ms} ms · ${step.usage.input} input tokens · ${step.usage.output} output tokens</p>
      ${json(step.reply)}
    </details>`).join('')
  return `<h3>#${number(id)} · ${escape(modelName(run.model))} · Seed ${run.seed}</h3>
    <p>${labels[run.scenario]} · ${run.mode === 'plain' ? 'Original 504' : 'With hint'}<br>
    ${usage.calls} model calls in ${seconds(usage.ms)} · ${usage.input} input / ${usage.output} output tokens</p>
    <h3>What the agent saw</h3>${steps}<p>${stops[run.stop]}</p>
    <h3>Private kitchen ledger</h3>${json(run.state)}
    <h3>Deterministic score</h3>${json(run.grade)}`
}
