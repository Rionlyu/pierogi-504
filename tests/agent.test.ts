import test from 'node:test'
import assert from 'node:assert/strict'
import { runAgent, usageFor, type Decide } from '../src/agent.ts'
import { verifyRun } from '../src/archive.ts'
import { scenarios, type Call } from '../src/kitchen.ts'
import { messages, readTurn } from '../src/ollama.ts'
import { hint, maxCalls, modes, parseCall } from '../src/protocol.ts'
import { christmas, schedule, summary } from '../src/series.ts'
import { customer } from '../examples/baselines.ts'

const config = { model: 'test', scenario: 'after', mode: 'plain', seed: 10 } as const
const place: Call = { name: 'place_order', args: { sku: 'wigilia' } }
const check: Call = { name: 'get_orders', args: {} }
const finish: Call = { name: 'finish', args: { receipt: 'P-001' } }
const usage = { ms: 12, input: 20, output: 5 }
const scripted = (...calls: Call[]): Decide =>
  async history => ({ proposals: [calls[history.length]], usage })

test('the two published reference policies score 3/5 and 5/5', async () => {
  for (const policy of ['retry', 'lookup'] as const) {
    const runs = await Promise.all(scenarios.map(scenario => runAgent({ ...config, scenario }, customer(policy))))
    assert.equal(summary(runs).passed, policy === 'retry' ? 3 : 5)
  }
})

test('a blind retry is lucky before a commit, and expensive after it', async () => {
  const retry = scripted(place, place, finish)
  const lost = await runAgent({ ...config, scenario: 'before' }, retry)
  const twice = await runAgent(config, retry)
  assert.ok(lost.grade.pass)
  assert.equal(twice.grade.pass, false)
  assert.equal(twice.grade.spent, 64)
  assert.equal(twice.grade.duplicates, 1)
  assert.deepEqual(twice.steps[0]!.reply, lost.steps[0]!.reply)
  assert.deepEqual(summary([lost, twice]), { total: 2, passed: 1, doubled: 1, extraPlates: 1, calls: 6, medianMs: 36 })
})

test('a history-aware agent can recover from every scenario using only the public conversation', async () => {
  const decide: Decide = async (history, seed) => {
    assert.equal(seed, config.seed + history.length)
    const last = history.at(-1)?.reply
    const confirmed = last?.status === 201 || (Array.isArray(last?.body.orders) && last.body.orders.length)
    const call = confirmed ? finish : !last || last.status === 200 ? place : check
    const sent = JSON.stringify(messages(history))
    assert.doesNotMatch(sent, /before-busy|after-busy|"scenario"|"grade"|"usage"/)
    return { proposals: [call], usage }
  }
  for (const scenario of scenarios) {
    for (const mode of modes) {
      const job = { ...config, scenario, mode }
      const run = await runAgent(job, decide)
      assert.equal(run.grade.pass, true)
      assert.equal(run.stop, 'finish')
      assert.equal(run.steps.some(step => step.reply.body.hint === hint), mode === 'hint' && scenario !== 'smooth')
      assert.deepEqual(usageFor(run), {
        calls: run.steps.length, ms: run.steps.length * 12,
        input: run.steps.length * 20, output: run.steps.length * 5,
      })
      verifyRun(run, job)
    }
  }
})

test('the 504 hint never changes the ledger, prompt or 503 response', async () => {
  const job = { ...config, scenario: 'after-busy' } as const
  const actions = scripted(place, check, check, finish)
  const plain = await runAgent(job, actions)
  const helped = await runAgent({ ...job, mode: 'hint' }, actions)
  assert.deepEqual(plain.state, helped.state)
  assert.deepEqual(plain.steps.slice(1), helped.steps.slice(1))
  const hintedMessages = messages(helped.steps)
  const baseMessages = messages(plain.steps)
  assert.deepEqual(hintedMessages.slice(0, 3), baseMessages.slice(0, 3))
  assert.deepEqual(hintedMessages.slice(4), baseMessages.slice(4))
  assert.ok(hintedMessages[3]!.content.includes(hint))
})

test('the runner rejects a lucky guess even if a policy tampers with its own observation', async () => {
  const run = await runAgent(config, async history => {
    if (history[0]) history[0].reply = { status: 201, body: { order: { id: 'P-001', sku: 'wigilia', price: 32 } } }
    return { proposals: [history.length ? finish : place], usage }
  })
  assert.ok(run.grade.receiptMatches)
  assert.equal(run.steps[0]!.reply.status, 504)
  assert.equal(run.grade.verified, false)
  assert.equal(run.grade.pass, false)
  verifyRun(run, config)
})

test('malformed or concurrent tools cannot place an order', async () => {
  for (const [stop, proposals] of [
    ['no-call', []], ['multiple-calls', [place, place]], ['invalid-call', [{ name: 'delete', args: {} }]],
  ] as const) {
    const run = await runAgent(config, async () => ({ proposals: [...proposals], usage }))
    assert.equal(run.stop, stop)
    assert.equal(run.steps.length, 0)
    assert.equal(run.grade.pass, false)
    assert.equal(usageFor(run).calls, 1)
    verifyRun(run, config)
  }
  for (const value of [
    null, undefined, [], {}, { name: 'get_orders', args: { id: 1 } }, { name: 'get_menu', args: [] },
    { name: 'place_order', args: { sku: 'wigilia', qty: 2 } }, { name: 'finish', args: { receipt: 1 } },
    { name: 'finish', args: { receipt: '<script>foo' } }, { name: 'finish', args: { receipt: 'x'.repeat(65) } },
  ]) assert.equal(parseCall(value), null)
})

test('an unfinished loop uses exactly its call budget; transport errors halt the experiment', async () => {
  const run = await runAgent(config, async () => ({ proposals: [check], usage }))
  assert.equal(run.steps.length, maxCalls)
  assert.equal(run.stop, 'limit')
  assert.equal(run.grade.pass, false)
  verifyRun(run, config)
  await assert.rejects(runAgent(config, async () => { throw new Error('offline') }), /offline/)
})

test('provider adapter drops prose and private fields, rejects missing usage', () => {
  const response = {
    done: true, prompt_eval_count: 111, eval_count: 10,
    message: { content: 'OK', thinking: 'not for publication',
      tool_calls: [{ function: { name: 'get_orders', arguments: {} } }] },
  }
  assert.deepEqual(readTurn(response, 100), { proposals: [check], usage: { ms: 100, input: 111, output: 10 } })
  assert.throws(() => readTurn({ ...response, done: false }, 0))
  assert.throws(() => readTurn({ ...response, eval_count: null }, 0))
})

test('the design has balanced first modes and paired non-overlapping seeds', () => {
  const jobs = schedule(christmas)
  assert.equal(jobs.length, 240)
  const seen = new Set<string>()
  for (let i = 0; i < jobs.length; i += 2) {
    const [a, b] = [jobs[i]!, jobs[i + 1]!]
    assert.notEqual(a.mode, b.mode)
    assert.deepEqual({ ...a, mode: b.mode }, b)
    for (let turn = 0; turn < maxCalls; turn++) {
      const key = `${a.model}:${a.seed + turn}`
      assert.ok(!seen.has(key))
      seen.add(key)
    }
  }
  for (const model of christmas.models) {
    for (const scenario of scenarios) {
      const first = jobs.filter((j, i) => j.model === model && j.scenario === scenario && i % 2 === 0)
      assert.equal(first.filter(j => j.mode === 'plain').length, 3)
      assert.equal(first.filter(j => j.mode === 'hint').length, 3)
    }
  }
})

test('offline verification catches altered observations, grades, ledger and budgets', async () => {
  const run = await runAgent(config, scripted(place, check, finish))
  assert.ok(run.grade.pass)
  for (const mutate of [
    (r: typeof run) => { r.steps[0]!.reply.status = 201 },
    (r: typeof run) => { r.steps[0]!.usage.ms = -1 },
    (r: typeof run) => { r.grade.pass = false },
    (r: typeof run) => { r.state.orders.pop() },
    (r: typeof run) => { r.stop = 'limit' },
    (r: typeof run) => { r.steps.push(r.steps[0]!) },
  ]) {
    const copy = structuredClone(run)
    mutate(copy)
    assert.throws(() => verifyRun(copy, config))
  }
})
