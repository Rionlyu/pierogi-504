import test from 'node:test'
import assert from 'node:assert/strict'
import { choose, clickTool, guestMessages } from '../src/guest.ts'

test('browser guest can select only an exact, currently visible dialog action', () => {
  const buttons = ['8 sauerkraut & mushroom pierogi 32 zł', 'Check orders', 'Give up']
  const click = { name: 'click', args: { label: 'Check orders' } }
  assert.equal(choose([click], buttons), 'Check orders')
  assert.deepEqual(clickTool(buttons).function.parameters.properties.label.enum, buttons)
  assert.equal(guestMessages({ text: 'Menu', buttons }).length, 2)
  for (const list of [
    [click, click], [], [{ name: 'other', args: click.args }], [{ name: 'click', args: { label: 'Check' } }],
    [{ name: 'click', args: { label: 'Close challenge' } }],
    [{ name: 'click', args: { label: 'Check orders', extra: 1 } }],
  ]) assert.throws(() => choose(list, buttons), /Nothing clicked/)
})
