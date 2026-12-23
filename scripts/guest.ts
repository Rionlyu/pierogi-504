import { parseArgs } from 'node:util'
import { launch } from '@e2e-dev/core'
import { web } from '@e2e-dev/web/engine'
import { choose, clickTool, guestMessages } from '../src/guest.ts'
import { complete, inventory, warm } from '../src/ollama.ts'
import { maxCalls } from '../src/protocol.ts'
import { christmas } from '../src/series.ts'
import { serve } from './serve.ts'

const { values } = parseArgs({ options: {
  model: { type: 'string' }, headed: { type: 'boolean' }, record: { type: 'boolean' },
} })
const model = values.model ?? christmas.models[0]!
await inventory([model])
await warm(model)
await using local = await serve()
await using host = await launch(web({ viewport: { width: 1180, height: 900 } }), {
  app: { url: local.origin }, headed: values.headed ?? false, artifactsDir: 'artifacts/guest', timeout: 8000,
})
await using session = await host.newSession()
const { browser, screen, app } = session
await app.open('/pierogi')
if (values.record) await app.startRecording({ name: 'guest' })
await screen.getByRole('button', 'Try it yourself').click()
const dialog = screen.getByRole('dialog')
const observe = () => browser.evaluate(() => {
  const game = document.querySelector<HTMLElement>('#challenge[open] #game')!
  return {
    text: game.innerText,
    buttons: Array.from(game.querySelectorAll('button'), b => b.innerText.replace(/\s+/g, ' ').trim()),
    finished: Boolean(game.querySelector('.game-result')),
  }
})
let view = await observe()
const conversation = guestMessages(view)
console.log(`Pierogi 504 · ${model} in Chromium · browser demo, outside the scored study`)
try {
  // The dialog fetched the menu on the first turn.
  for (let turn = 1; turn < maxCalls && !view.finished; turn++) {
    const result = await complete(model, conversation, [clickTool(view.buttons)], christmas.seed + turn)
    const label = choose(result.proposals, view.buttons)
    console.log(`${turn + 1}. click(${JSON.stringify(label)}) · ${result.usage.ms} ms`)
    await dialog.getByRole('button', label, { exact: true }).click()
    view = await observe()
    conversation.push(
      { role: 'assistant', content: '', tool_calls: [{ function: { name: 'click', arguments: { label } } }] },
      { role: 'tool', tool_name: 'click', content: view.text },
    )
  }
} finally {
  // A rejected click or interrupted model call is useful to inspect too.
  console.log(view.text)
  console.log(await app.screenshot('outcome'))
  if (values.record) console.log(...await app.stopRecording())
}
