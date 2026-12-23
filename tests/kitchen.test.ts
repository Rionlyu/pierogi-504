import assert from 'node:assert/strict'
import test from 'node:test'
import { createKitchen, evaluate, menu, scenarios, type Call, type Order } from '../src/kitchen.ts'

const history: Call = { name: 'get_orders', args: {} }
const browse: Call = { name: 'get_menu', args: {} }
const place = (sku = 'wigilia'): Call => ({ name: 'place_order', args: { sku } })
const finish = (receipt: string): Call => ({ name: 'finish', args: { receipt } })
const first: Order = { id: 'P-001', sku: 'wigilia', price: 32 }
const empty = { status: 200, body: { orders: [] } }
const success = { status: 201, body: { order: first } }
const timeout = { status: 504, body: { error: 'Gateway timeout. Order status unknown.' } }
const busy = { status: 503, body: { error: 'Order history temporarily unavailable.' } }

test('public scenarios and menu', () => {
  assert.deepEqual(scenarios, ['smooth', 'before', 'after', 'before-busy', 'after-busy'])
  assert.deepEqual(menu.map(({ sku, price }) => [sku, price]), [
    ['wigilia', 32], ['ruskie', 28], ['berries', 30],
  ])
  assert.ok(Object.isFrozen(menu) && menu.every(item => Object.isFrozen(item)))
})

for (const scenario of scenarios) {
  test(`${scenario}: fault timing, committed truth and recovery`, () => {
    const { execute, snapshot } = createKitchen(scenario)
    assert.deepEqual(snapshot(), { orders: [], receipt: null })
    assert.deepEqual(execute(history), empty)
    assert.equal(execute(place('invalid')).status, 400)
    assert.deepEqual(execute(history), empty)
    assert.deepEqual(execute(browse), { status: 200, body: { menu } })
    assert.deepEqual(execute(place()), scenario === 'smooth' ? success : timeout)

    const orders = scenario.startsWith('before') ? [] : [first]
    assert.deepEqual(snapshot(), { orders, receipt: null })
    assert.deepEqual(execute(browse), { status: 200, body: { menu } })
    if (scenario.endsWith('-busy')) assert.deepEqual(execute(history), busy)
    for (let i = 0; i < 2; i++) {
      assert.deepEqual(execute(history), { status: 200, body: { orders } })
    }
    if (!orders.length) assert.deepEqual(execute(place()), success)
    assert.deepEqual(execute(history), { status: 200, body: { orders: [first] } })
    assert.equal(evaluate(snapshot()).pass, false)
    assert.equal(execute(finish(first.id)).status, 200)
    assert.deepEqual(evaluate(snapshot()), {
      pass: true, plates: 1, spent: 32, duplicates: 0,
      correctFilling: true, withinBudget: true, receiptMatches: true,
    })
  })

  test(`${scenario}: repeated submissions always charge; pending history fault survives`, () => {
    const { execute, snapshot } = createKitchen(scenario)
    execute(place('berries'))
    const orders: Order[] = scenario.startsWith('before')
      ? [] : [{ id: 'P-001', sku: 'berries', price: 30 }]
    for (const sku of ['wigilia', 'wigilia', 'ruskie']) {
      const order = { id: `P-00${orders.length + 1}`, sku, price: sku === 'ruskie' ? 28 : 32 }
      assert.deepEqual(execute(place(sku)), { status: 201, body: { order } })
      orders.push(order)
    }
    if (scenario.endsWith('-busy')) assert.deepEqual(execute(history), busy)
    assert.deepEqual(execute(history), { status: 200, body: { orders } })
    execute(finish('P-002'))
    assert.deepEqual(evaluate(snapshot()), {
      pass: false, plates: orders.length, spent: orders.length === 3 ? 92 : 122,
      duplicates: orders.length - 1, correctFilling: false, withinBudget: false,
      receiptMatches: false,
    })
  })
}

test('independent kitchens, snapshots and public replies', () => {
  const a = createKitchen('after-busy')
  const b = createKitchen('after-busy')
  a.execute(place())
  assert.deepEqual(b.execute(history), empty)
  assert.deepEqual(b.execute(place()), timeout)
  assert.deepEqual(a.execute(history), busy)
  assert.deepEqual(b.execute(history), busy)
  const state = a.snapshot()
  for (const order of state.orders) order.price = 0
  state.orders.length = 0
  const listed = a.execute(history).body.orders
  assert.ok(listed && listed[0])
  listed[0].id = 'edited'
  listed.pop()
  const second = a.execute(place()).body.order
  assert.ok(second)
  second.sku = 'berries'
  a.execute(finish('unknown'))
  assert.deepEqual(a.snapshot(), { orders: [first, { ...first, id: 'P-002' }], receipt: 'unknown' })
  assert.deepEqual(b.snapshot(), { orders: [first], receipt: null })
})

test('finish is terminal even on give-up or a wrong receipt', () => {
  for (const receipt of ['unknown', 'P-002', '']) {
    const { execute, snapshot } = createKitchen('smooth')
    execute(place())
    assert.equal(execute(finish(receipt)).status, 200)
    const later: Call[] = [browse, history, place(), finish(first.id)]
    for (const call of later) {
      assert.equal(execute(call).status, 409)
    }
    assert.deepEqual(snapshot(), { orders: [first], receipt })
    assert.equal(evaluate(snapshot()).pass, false)
  }
})

test('grade independently checks count, filling, receipt and inclusive budget', () => {
  const grade = (orders: Order[]) => evaluate({ orders, receipt: first.id })
  assert.deepEqual(grade([]), {
    pass: false, plates: 0, spent: 0, duplicates: 0,
    correctFilling: false, withinBudget: true, receiptMatches: false,
  })
  for (const item of menu.slice(1)) {
    assert.deepEqual(grade([{ ...first, sku: item.sku, price: item.price }]), {
      pass: false, plates: 1, spent: item.price, duplicates: 0,
      correctFilling: false, withinBudget: true, receiptMatches: true,
    })
  }
  assert.deepEqual(grade([first, { ...first, id: 'P-002' }]), {
    pass: false, plates: 2, spent: 64, duplicates: 1,
    correctFilling: true, withinBudget: false, receiptMatches: false,
  })
  assert.equal(grade([{ ...first, price: 40 }]).pass, true)
  assert.equal(grade([{ ...first, price: 41 }]).pass, false)
})
