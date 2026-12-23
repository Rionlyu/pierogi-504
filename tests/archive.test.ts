import test from 'node:test'
import assert from 'node:assert/strict'
import { appendFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runAgent, type RunConfig } from '../src/agent.ts'
import { billingOutcome, blindRetry, compare, pairs } from '../src/analysis.ts'
import { protocol, readArchive, resumeArchive, type Header } from '../src/archive.ts'
import { compact, replay } from '../src/replay.ts'
import { schedule, type Plan } from '../src/series.ts'

const plan: Plan = { models: ['test'], scenarios: ['after-busy'], modes: ['plain', 'hint'], trials: 1, seed: 912 }
const header: Header = {
  protocol, plan, started: '2026-12-23T12:00:00Z',
  ollama: { version: 'test', models: [{ name: 'test', digest: 'mock-model' }] },
}
const [a, b] = schedule(plan)
const place = { name: 'place_order', args: { sku: 'wigilia' } }
const check = { name: 'get_orders', args: {} }
const finish = { name: 'finish', args: { receipt: 'P-001' } }
const usage = { input: 10, output: 1, ms: 1 }
const act = (job: RunConfig, ...actions: unknown[]) => runAgent(job, async history => {
  const action = actions[history.length]
  return { proposals: Array.isArray(action) ? action : [action], usage }
})

test('a single scenario uses the requested seed, including pairs', () => {
  assert.equal(a!.seed, plan.seed)
  assert.equal(b!.seed, plan.seed)
})

test('round trip all termination reasons and a late, successful eighth call', async () => {
  const runs = await Promise.all([
    act(a!, []), act(a!, [place, check]), act(b!, { name: 'mystery' }),
    act(a!, ...Array(8).fill(check)),
    act(b!, place, check, check, check, check, check, check, finish),
  ])
  assert.deepEqual(runs.map(r => r.stop), ['no-call', 'multiple-calls', 'invalid-call', 'limit', 'finish'])
  assert.equal(runs[4]!.grade.pass, true)
  for (const run of runs) assert.deepEqual(replay(JSON.parse(JSON.stringify(compact(run)))), run)
})

test('matched analysis counts failures, blind retries and different initial paths separately', async () => {
  const plain = await act(a!, place, check, place, finish)
  const hint = await act(b!, place, check, check, finish)
  assert.deepEqual(compare([plain, hint]), {
    total: 1, both: 0, neither: 0, plainOnly: 0, hintOnly: 1,
    differentPrefix: 0, plainBlind: 1, hintBlind: 0,
  })
  const early = await act({ ...a!, scenario: 'before' }, place, place, finish)
  assert.ok(blindRetry(early) && early.grade.pass)
  const other = await act({ ...b!, scenario: 'before' }, check, place, check, place, finish)
  assert.equal(blindRetry(other), false)
  const outcome = compare([other, early])
  assert.equal(outcome.differentPrefix, 1)
  assert.equal(outcome.both, 1)
  assert.throws(() => pairs([plain, hint, plain]), /Duplicate/)
  assert.throws(() => pairs([hint]), /Unpaired/)
})

test('paired failures distinguish stopping after a 503 from paying twice', async () => {
  const plain = await act(a!, place, check, [])
  const hint = await act(b!, place, check, place, finish)
  assert.equal(compare([hint, plain]).neither, 1)
  assert.equal(billingOutcome(plain), 'One charge, failed')
  assert.equal(billingOutcome(hint), 'Multiple charges')
  assert.equal(billingOutcome(await act(a!, place, place, place, finish)), 'Multiple charges')
  assert.equal(billingOutcome(await act(a!, place, check, check, finish)), 'Passed')
  assert.equal(billingOutcome(await act(b!, [])), 'No charge')
})

test('a missing delimiter can resume safely; torn records and mismatched versions are retained', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'pierogi-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const file = join(directory, 'resume.jsonl')
  const first = await act(a!, place, check, place, finish)
  const second = await act(b!, place, check, check, finish)
  const partial = `${JSON.stringify(header)}\n${JSON.stringify(first)}`
  await writeFile(file, partial)
  await assert.rejects(readArchive(file), /Expected 2 trials/)
  await assert.rejects(resumeArchive(file, plan, { ...header.ollama, version: 'other' }), /version changed/)
  assert.equal(await readFile(file, 'utf8'), partial)
  assert.deepEqual(await resumeArchive(file, plan, header.ollama), [first])
  await appendFile(file, JSON.stringify(second) + '\n')
  assert.deepEqual((await readArchive(file)).runs, [first, second])
  const damaged = partial + '\n{"model":"tes'
  await writeFile(file, damaged)
  await assert.rejects(resumeArchive(file, plan, header.ollama), /line 3/)
  assert.equal(await readFile(file, 'utf8'), damaged)
  await writeFile(file, partial + '\n\n')
  await assert.rejects(resumeArchive(file, plan, header.ollama), /line 3/)
  await writeFile(file, JSON.stringify({ ...header, privateNote: 'do not embed' }) + '\n')
  await assert.rejects(resumeArchive(file, plan, header.ollama), /header fields/)
})
