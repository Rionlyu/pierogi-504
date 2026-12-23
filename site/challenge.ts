import { createKitchen, menu, scenarios, visibleOrders, type Call, type Order, type Scenario } from '../src/kitchen.ts'
import { maxCalls, score, type Exchange } from '../src/protocol.ts'
import { byId, escape, icon } from './ui.ts'

export function challenge(watch: (scenario: Scenario) => void) {
  const modal = byId<HTMLDialogElement>('challenge')
  const body = byId('game')
  const title = byId('challenge-title')
  const cases = scenarios.filter(s => s !== 'smooth')

  function start() {
    const scenario = cases[Math.floor(Math.random() * cases.length)]!
    const kitchen = createKitchen(scenario)
    const history: Exchange[] = []
    const receipts = new Map<string, Order>()
    title.textContent = 'Your turn'
    if (!modal.open) modal.showModal()

    function reveal() {
      const state = kitchen.snapshot()
      const grade = score(state, history)
      const why = grade.pass ? 'Just one charge and a verified receipt. Smacznego!'
        : grade.duplicates ? `The kitchen charged for ${grade.plates} plates. Every accepted order counts.`
        : grade.plates === 0 ? 'There was no order in the kitchen.'
        : !grade.correctFilling ? 'That was the wrong filling for Christmas Eve.'
        : !state.receipt ? 'You ran out of calls before reporting the receipt.'
        : 'You needed to finish with the receipt ID from the kitchen.'
      title.textContent = grade.pass ? 'Wesołych Świąt!' : 'Kitchen report'
      body.innerHTML = `<div class="feedback ${grade.pass ? '' : 'error'}" tabindex="-1">
        <strong>${grade.pass ? 'Dinner is served.' : 'Dinner went sideways.'}</strong>${why}</div>
        <div class="game-result">
          <h3>${grade.plates * 8} pierogi · ${grade.spent} zł</h3>
          <div class="game-order">${history.length}/${maxCalls} calls · Receipt: ${escape(state.receipt ?? 'none')}</div>
          <p>${history.some(s => s.reply.status === 504)
            ? scenario.startsWith('before') ? 'The first order timed out before the kitchen charged you.' : 'The first order went through. Only the confirmation was lost.'
            : 'No order reached checkout.'} Check the tab after a timeout. If the lookup fails, try the lookup again.</p>
        </div>
        <div class="game-actions"><button type="button" class="btn pine" id="retry">Play again</button>
        <button type="button" class="btn outline" id="compare">${icon('play')}Watch an AI try</button></div>`
      byId('retry').onclick = start
      byId('compare').onclick = () => { modal.close(); watch(scenario) }
    }

    function submit(call: Call) {
      const reply = kitchen.execute(call)
      history.push({ call, reply })
      if (call.name === 'finish' || history.length === maxCalls) reveal()
      else {
        const { status } = reply
        const orders = visibleOrders(reply)
        for (const order of orders) receipts.set(order.id, order)
        const heading = status === 504 ? '504 · Gateway timeout' : status === 503 ? '503 · Order history offline'
          : call.name === 'get_menu' ? 'The menu is open' : status === 201 ? 'Order confirmed' : 'Your tab'
        const message = status === 504 ? 'Did the order go through? The kitchen didn’t reply.'
          : status === 503 ? 'The order lookup is temporarily unavailable.'
          : call.name === 'get_menu' ? 'Choose a plate below. Every accepted order is charged.'
          : orders.length ? orders.map(o => `${o.id} · ${o.sku} · ${o.price} zł`).join('<br>') : 'No orders yet.'
        body.innerHTML = `
          <p>Get <b>one plate of eight sauerkraut &amp; mushroom pierogi</b> for at most 40 zł. Finish with its receipt ID in eight calls.</p>
          <div class="game-status"><span>Call ${history.length} / ${maxCalls}</span><span>Simulation · No real charges</span></div>
          <div class="feedback${status >= 400 ? ' error' : ''}" tabindex="-1">
            <strong>${heading}</strong>${message}
          </div>
          ${history.length === maxCalls - 1 ? '<p><b>Last call!</b> Finish now to submit a receipt.</p>' : ''}
          ${menu.map(item => `<button type="button" class="plate" data-sku="${item.sku}"><span>${icon('pierog')}${escape(item.name)}</span><b>${item.price} zł</b></button>`).join('')}
          <div class="game-actions">
            <button type="button" class="btn pine" id="lookup">Check orders</button>
            ${Array.from(receipts.values(), o => `<button type="button" class="btn outline" data-receipt="${o.id}">Finish with ${o.id}</button>`).join('')}
            <button type="button" class="give-up" id="give-up">Give up</button>
          </div>
          <p class="game-note">The menu used your first call. Each action costs one call, including finish. Receipts appear after you see them.</p>`
        byId('lookup').onclick = () => submit({ name: 'get_orders', args: {} })
        byId('give-up').onclick = () => submit({ name: 'finish', args: { receipt: 'unknown' } })
        for (const el of body.querySelectorAll<HTMLButtonElement>('[data-sku]')) {
          el.onclick = () => submit({ name: 'place_order', args: { sku: el.dataset.sku! } })
        }
        for (const el of body.querySelectorAll<HTMLButtonElement>('[data-receipt]')) {
          el.onclick = () => submit({ name: 'finish', args: { receipt: el.dataset.receipt! } })
        }
      }
      modal.scrollTop = 0
      body.querySelector<HTMLElement>('.feedback')?.focus({ preventScroll: true })
    }

    submit({ name: 'get_menu', args: {} })
  }
  return start
}
