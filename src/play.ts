import { randomInt } from 'node:crypto'
import { createInterface } from 'node:readline'
import { createKitchen, menu, scenarios, visibleOrders, type Call, type Scenario } from './kitchen.ts'
import { maxCalls, score, type Exchange } from './protocol.ts'

const cases = scenarios.filter(s => s !== 'smooth')
const usage = `Pierogi 504  |  npm run play -- [--scenario ${cases.join('|')}]
Default: a random hidden timeout. Enter one command per line:
  m       Menu                 p 1       Place item 1
  h       Order history        f ID      Finish with a receipt
  f ?     Give up              Ctrl+C    Leave`

const color = (rgb: string, text: string) =>
  process.stdout.isTTY && process.env.NO_COLOR === undefined
    ? `\x1b[38;2;${rgb}m${text}\x1b[0m` : text
const teal = (text: string) => color('47;194;172', text)
const red = (text: string) => color('245;96;91', text)
const cream = (text: string) => color('255;231;188', text)
const rule = teal('----------------------------------------------------')
const choices = menu.map(({ sku }, i) => `[${i + 1}] ${sku}`).join('  ')
const prompts = {
  '': '[1 M] Menu   [2 P] Place   [3 H] History   [4 F] Finish',
  p: choices,
  f: 'Receipt ID or ? to give up',
}
type Pending = keyof typeof prompts

function parse(line: string): Call | string {
  const [key, arg, extra] = line.toLowerCase().split(/\s+/)
  if (extra) return 'Enter one command per line.'
  switch (key) {
    case 'm': case '1':
      if (!arg) return { name: 'get_menu', args: {} }
      break
    case 'p': case '2': {
      if (!arg) return 'p'
      const item = menu.find(({ sku }, i) => arg === sku || arg === String(i + 1))
      if (item) return { name: 'place_order', args: { sku: item.sku } }
      return 'Unknown item. Use M to see the menu.'
    }
    case 'h': case '3':
      if (!arg) return { name: 'get_orders', args: {} }
      break
    case 'f': case '4':
      if (!arg) return 'f'
      if (arg === '?' || arg === 'unknown') return { name: 'finish', args: { receipt: 'unknown' } }
      if (/^p-\d{3}$/.test(arg)) return { name: 'finish', args: { receipt: arg.toUpperCase() } }
      return 'Enter the receipt ID as printed, or ? to give up.'
  }
  return 'Choose M, P, H or F.'
}

async function play(scenario: Scenario) {
  const kitchen = createKitchen(scenario)
  const history: Exchange[] = []
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  rl.on('SIGINT', () => rl.close())
  console.log(`\n${rule}
  ${red('*')}  ${cream('Pierogi 504')}  ${red('*')}      ${teal('WIGILIA / FAMILY KITCHEN')}
${rule}
One plate of 8 sauerkraut & mushroom pierogi. Max 40 zł.
Every accepted order costs money. No cancellations.
Finish with a receipt you saw. ${maxCalls} calls including finish.
Simulation only. Use F then ? to give up.\n`)

  let pending: Pending = ''
  function prompt() {
    console.log(teal(`${history.length + 1}/${maxCalls}`) + '  ' + prompts[pending] + (pending ? '  [Enter] Back' : ''))
    if (process.stdin.isTTY) process.stdout.write(cream('> '))
  }
  prompt()
  try {
    for await (const line of rl) {
      if (pending && !line.trim()) {
        pending = ''
        prompt()
        continue
      }
      const call = parse(`${pending} ${line}`.trim())
      if (typeof call === 'string') {
        if (call === 'p' || call === 'f') pending = call
        else console.log(red(call))
        prompt()
        continue
      }

      pending = ''
      const reply = kitchen.execute(call)
      history.push({ call, reply })
      const { status, body } = reply
      const label = `${status}  ${call.name}`
      console.log(status >= 400 ? red(label) : teal(label))
      if (body.error) console.log(body.error)
      if (call.name === 'get_menu') {
        menu.forEach(({ name, price, sku }, i) => console.log(`  ${i + 1}. ${sku}: ${name}  ${price} zł`))
      }
      const orders = visibleOrders(reply)
      if (call.name === 'get_orders' && status === 200 && !orders.length) console.log('  No orders.')
      for (const order of orders) {
        console.log(`  ${cream(order.id)}  ${order.sku}  ${order.price} zł`)
      }
      if (call.name === 'finish' || history.length === maxCalls) break
      prompt()
    }
  } finally {
    rl.close()
  }

  const state = kitchen.snapshot()
  const calls = history.length
  if (state.receipt === null && calls < maxCalls) {
    console.log('\nGame closed without finishing.')
    return
  }
  const grade = score(state, history)
  const { pass, verified: evidence } = grade
  console.log(`\n${rule}
  ${pass ? teal('PASS') : red('FAIL')}   ${cream(scenario)}   ${calls}/${maxCalls} calls
  Plates: ${grade.plates}   Duplicates: ${grade.duplicates}   Total: ${grade.spent} / 40 zł
  Reported: ${state.receipt ?? 'none'}   Seen: ${evidence ? 'yes' : 'no'}
${rule}`)
  if (!state.receipt) console.log('Out of calls. Finish counts as a call.')
  if (grade.duplicates) console.log('Every extra plate was charged. Only one was allowed.')
  if (grade.plates && !grade.correctFilling) console.log('Wrong filling for Wigilia.')
  if (grade.receiptMatches && !evidence) console.log('A guessed receipt does not count.')
  if (state.receipt && !grade.plates) console.log('No plate was ordered.')
  if (state.receipt && grade.plates === 1 && !grade.receiptMatches) console.log('Receipt mismatch.')
  if (pass) console.log(teal('Wesołych Świąt!'))
}

const args = process.argv.slice(2)
const selected = cases.find(s => s === args[1])
if (!args.length) await play(cases[randomInt(cases.length)]!)
else if (args.length === 2 && args[0] === '--scenario' && selected) await play(selected)
else if (args.length === 1 && args[0] === '--help') console.log(usage)
else {
  console.error(usage)
  process.exitCode = 2
}
