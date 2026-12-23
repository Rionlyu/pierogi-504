import test from 'node:test'
import assert from 'node:assert/strict'
import { inventory, ollama } from '../src/ollama.ts'
import { task } from '../src/protocol.ts'

const name = 'kitchen:4b'
const tag = { name, digest: 'example' }

test('only installed local models with native tools can run', async t => {
  let info: unknown = { capabilities: ['tools'] }
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.ok(url.startsWith('http://127.0.0.1:11434/api/'))
    assert.equal(init.redirect, 'error')
    if (url.endsWith('tags')) return Response.json({ models: [tag] })
    if (url.endsWith('version')) return Response.json({ version: 'test' })
    return Response.json(info)
  })
  assert.deepEqual(await inventory([name]), { models: [tag], version: 'test' })
  await assert.rejects(inventory(['missing']), /Missing local/)
  for (const unsupported of [
    { capabilities: ['tools'], remote_host: 'https://example.test' },
    { capabilities: ['tools'], remote_model: 'cloud' }, { capabilities: ['vision'] }, {},
  ]) {
    info = unsupported
    await assert.rejects(inventory([name]), /local model/)
  }
})

test('one local chat call carries the protocol, a seed and no model secrets', async t => {
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, 'http://127.0.0.1:11434/api/chat')
    assert.equal(init.method, 'POST')
    assert.equal(new Headers(init.headers).get('authorization'), null)
    const data = JSON.parse(String(init.body))
    assert.equal(data.messages[1].content, task)
    assert.equal(data.messages.length, 2)
    assert.equal(data.tools.length, 4)
    assert.deepEqual(data.options, { temperature: 0.6, num_predict: 192, num_ctx: 4096, seed: 125 })
    assert.equal(data.think, false)
    return Response.json({
      done: true, eval_count: 7, prompt_eval_count: 30,
      message: { tool_calls: [{ function: { name: 'get_menu', arguments: {} } }] },
    })
  })
  const { proposals } = await ollama(name)([], 125)
  assert.deepEqual(proposals, [{ name: 'get_menu', args: {} }])
})
