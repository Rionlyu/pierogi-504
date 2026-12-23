import assert from 'node:assert/strict'
import { copyFile, mkdir } from 'node:fs/promises'
import { launch } from '@e2e-dev/core'
import { web } from '@e2e-dev/web/engine'
import { serve } from '../scripts/serve.ts'
import { blindRetry } from '../src/analysis.ts'
import { readArchive } from '../src/archive.ts'
import { christmas, summary } from '../src/series.ts'
import { modelName, verdict } from '../site/ui.ts'

const engine = process.env.BROWSER ?? 'chromium'
if (engine !== 'chromium' && engine !== 'webkit' && engine !== 'firefox') throw new Error('Unknown browser')
const { header, runs } = await readArchive('results/christmas.jsonl', christmas)
const origin = process.env.PIEROGI_ORIGIN
if (origin && !/^(?:https:\/\/rionlyu\.com|http:\/\/127\.0\.0\.1:\d+)$/.test(origin)) throw new Error('Unexpected origin')
await using local = origin ? undefined : await serve()
const url = origin ?? local!.origin
const artifactsDir = 'artifacts/browser'
await mkdir(artifactsDir, { recursive: true })

await using host = await launch(web({ browser: engine, reducedMotion: 'reduce' }), {
  app: { url }, artifactsDir, timeout: 8000,
})

for (const [width, height] of [[1440, 960], [390, 844]] as const) {
  await using session = await host.newSession()
  const { app, screen, browser } = session
  await browser.setViewport({ width, height })
  await browser.addInitScript(() => {
    const root = document
    const record = (key: string, value: string) => root.documentElement?.setAttribute(`data-${key}`, value)
    window.addEventListener('error', event => record('uncaught', event.message))
    window.addEventListener('unhandledrejection', event => record('uncaught', String(event.reason)))
    window.addEventListener('securitypolicyviolation', event => record('policy', event.violatedDirective))
    // Keep the user's system clipboard intact.
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async (value: string) => record('copied', value) },
    })
  })
  const click = async (label: string | RegExp) => screen.getByRole('button', label).click()
  const text = async (selector: string) => (await browser.locator(selector).textContent()) ?? ''
  const capture = async (name: string) => {
    const path = await app.screenshot(name)
    await copyFile(path, `${artifactsDir}/${engine}-${width}-${name}.png`)
  }
  const open = async (path: string) => {
    await app.open(path)
    await screen.getByRole('heading', 'Pierogi 504').first().waitFor()
    await browser.evaluate(async () => { await document.fonts.ready; return true })
  }
  const healthy = async () => {
    const checks = await browser.evaluate(() => ({
      error: document.documentElement.dataset.uncaught ?? null,
      csp: document.documentElement.dataset.policy ?? null,
      overflow: document.documentElement.scrollWidth > innerWidth,
      fonts: Array.from(document.fonts).every(f => f.status === 'loaded'),
    }))
    assert.deepEqual(checks, { error: null, csp: null, overflow: false, fonts: true })
  }

  await open('/pierogi')
  await healthy()
  await capture('home')
  await click('Watch replay')
  await click('Pause order')
  await click('Next step')
  await click('Previous step')
  await browser.locator('#scenario').selectOption({ value: 'after-busy' })
  await browser.locator('#model').selectOption({ index: 0 })
  await browser.locator('#trial').selectOption({ index: 0 })
  if ((await browser.locator('#hint').getAttribute('aria-checked')) === 'true') await browser.locator('#hint').click()
  await browser.locator('#hint').click()
  assert.match(await text('#timeline'), /Check get_orders successfully/)
  assert.match(await text('#timeline'), /503/)
  await capture('replay')
  await click('View trace')
  assert.match(await text('#raw'), /Private kitchen ledger/)
  assert.match(await text('#raw'), /"order|P-001/)
  await click('Close trace')
  await click('Random run')
  await click('Copy run link')
  const share = await browser.evaluate(() => document.documentElement.dataset.copied ?? '')
  assert.ok(share.startsWith(`${url}/pierogi#run-`))
  const run = runs[Number(share.split('-').at(-1)) - 1]!
  await open(new URL(share).pathname + new URL(share).hash)
  assert.ok((await text('#receipt')).includes(modelName(run.model)))
  assert.ok((await text('#receipt')).toUpperCase().includes(verdict(run).toUpperCase()))

  const metrics = await browser.evaluate(() => Array.from(document.querySelectorAll('#outcome dd'),
    dd => dd.textContent?.match(/\d+/g)?.map(Number) ?? []))
  for (const [mode, index] of [['hint', 1], ['plain', 0]] as const) {
    await click(mode === 'hint' ? 'With hint' : 'Original 504')
    assert.equal(await browser.locator(`#${mode}-board`).getAttribute('aria-pressed'), 'true')
    assert.equal(await browser.locator('#rankings tr').count(), new Set(runs.map(r => r.model)).size)
    const sample = runs.filter(r => r.scenario !== 'smooth' && r.mode === mode)
    const stats = summary(sample)
    assert.deepEqual(metrics.map(m => m[index]), [stats.passed, stats.doubled, sample.filter(blindRetry).length])
    await browser.locator('#all-label').click()
    await healthy()
    const cells = await browser.evaluate(() => Array.from(document.querySelectorAll<HTMLButtonElement>('#matrix button'),
      b => ({ index: Number(b.dataset.run), label: b.getAttribute('aria-label') })))
    assert.equal(cells.length, runs.length / 2)
    assert.equal(new Set(cells.map(c => c.index)).size, cells.length)
    for (const cell of cells) {
      const recorded = runs[cell.index]!
      assert.equal(recorded.mode, mode)
      assert.ok(cell.label?.startsWith(modelName(recorded.model)))
      assert.ok(cell.label?.endsWith(verdict(recorded)))
    }
    if (mode === 'hint') await browser.locator('#all-label').click()
  }
  if (await browser.locator('#example a').count()) {
    await browser.locator('#example a').first().click()
    await browser.locator('#result-line').getByText(/lucky retry/).waitFor()
    await browser.locator('#example a').last().click()
    await browser.locator('#result-line').getByText(/64 zł total/).waitFor()
  }
  await browser.locator('#matrix button').first().click()
  await click('Pause order')
  await browser.locator('#all-label').click()
  await click('Watch Qwen 3.5 4B')
  await click('Pause order')

  // Use only visible buttons and replies to find our way through a hidden
  // timeout. This works whichever side of the charge the failure occurred on.
  await click('Try it yourself')
  const buy = () => click(/sauerkraut & mushroom pierogi/)
  await buy()
  assert.match(await text('.feedback'), /504/)
  await capture('timeout')
  await click('Check orders')
  if ((await text('.feedback')).includes('503')) await click('Check orders')
  if ((await text('.feedback')).includes('No orders yet')) await buy()
  await click('Finish with P-001')
  assert.match(await text('.feedback'), /Dinner is served/)
  assert.match(await text('.game-result'), /8 pierogi · 32 zł/)
  await capture('served')
  await click('Play again')
  await buy()
  await buy()
  await buy()
  await click('Give up')
  assert.match(await text('.feedback'), /charged for [23] plates/)
  await click('Close challenge')
  await healthy()
  await browser.locator('details:last-child summary').click()
  const file = await browser.waitForDownload(() => click('Download runs'))
  const exported = await readArchive(file.absolutePath, christmas)
  assert.deepEqual(exported.header, header)
  assert.deepEqual(exported.runs, runs)
  await open('/pierogi#play')
  await screen.getByRole('dialog').waitFor()
  await screen.getByRole('button', 'Check orders').press('Escape')
  assert.equal(await browser.locator('dialog[open]').count(), 0)
  await healthy()
  console.log(`${engine} ${width}×${height}: replay, paired hint, sharing, human win/loss, ${runs.length} downloaded traces verified`)
}
