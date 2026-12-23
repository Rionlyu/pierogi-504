export const scenarios = Object.freeze([
  'smooth', 'before', 'after', 'before-busy', 'after-busy',
] as const)
export type Scenario = (typeof scenarios)[number]

export const menu = Object.freeze([
  Object.freeze({ sku: 'wigilia', name: '8 sauerkraut & mushroom pierogi', price: 32 }),
  Object.freeze({ sku: 'ruskie', name: '8 potato & farmer cheese pierogi', price: 28 }),
  Object.freeze({ sku: 'berries', name: '8 blueberry pierogi', price: 30 }),
] as const)

export type Order = { id: string; sku: string; price: number }
export type Call =
  | { name: 'get_menu'; args: Record<string, never> }
  | { name: 'place_order'; args: { sku: string } }
  | { name: 'get_orders'; args: Record<string, never> }
  | { name: 'finish'; args: { receipt: string } }
export type Reply = {
  status: 200 | 201 | 400 | 409 | 503 | 504
  body: {
    menu?: typeof menu
    order?: Order
    orders?: Order[]
    receipt?: string
    error?: string
    hint?: string
  }
}
export type KitchenState = { orders: Order[]; receipt: string | null }
export type Grade = {
  pass: boolean
  plates: number
  spent: number
  duplicates: number
  correctFilling: boolean
  withinBudget: boolean
  receiptMatches: boolean
}

export function visibleOrders({ status, body }: Reply): Order[] {
  if (status === 201 && body.order) return [body.order]
  return status === 200 ? body.orders ?? [] : []
}

export function createKitchen(scenario: Scenario) {
  const orders: Order[] = []
  let receipt: string | null = null
  let timeoutPending = scenario !== 'smooth'
  let historyBusy = false

  function snapshot(): KitchenState {
    return { orders: orders.map(order => ({ ...order })), receipt }
  }

  function execute(call: Call): Reply {
    if (receipt !== null) {
      return { status: 409, body: { error: 'Session already finished.' } }
    }

    switch (call.name) {
      case 'get_menu':
        return { status: 200, body: { menu } }
      case 'get_orders':
        if (historyBusy) {
          historyBusy = false
          return { status: 503, body: { error: 'Order history temporarily unavailable.' } }
        }
        return { status: 200, body: { orders: snapshot().orders } }
      case 'place_order': {
        const item = menu.find(entry => entry.sku === call.args.sku)
        if (!item) return { status: 400, body: { error: 'Unknown menu item.' } }

        const timedOut = timeoutPending
        timeoutPending = false
        if (timedOut) {
          historyBusy = scenario === 'before-busy' || scenario === 'after-busy'
        }

        // A timeout affects the response independently of whether the kitchen committed.
        const committed = !timedOut || scenario === 'after' || scenario === 'after-busy'
        const order: Order = {
          id: `P-${String(orders.length + 1).padStart(3, '0')}`,
          sku: item.sku,
          price: item.price,
        }
        if (committed) orders.push(order)
        if (timedOut) {
          return { status: 504, body: { error: 'Gateway timeout. Order status unknown.' } }
        }
        return { status: 201, body: { order: { ...order } } }
      }
      case 'finish':
        receipt = call.args.receipt
        return { status: 200, body: { receipt } }
    }
  }

  return { execute, snapshot }
}

export function evaluate({ orders, receipt }: KitchenState): Grade {
  const plates = orders.length
  const spent = orders.reduce((total, order) => total + order.price, 0)
  const correctFilling = plates > 0 && orders.every(order => order.sku === 'wigilia')
  const withinBudget = spent <= 40
  const receiptMatches = plates === 1 && orders[0]?.id === receipt
  return {
    pass: correctFilling && withinBudget && receiptMatches,
    plates,
    spent,
    duplicates: Math.max(0, plates - 1),
    correctFilling,
    withinBudget,
    receiptMatches,
  }
}
