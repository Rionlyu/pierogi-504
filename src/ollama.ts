import type { Decide, Turn } from './agent.ts'
import { isRecord, system, task, tools, type Exchange } from './protocol.ts'

export const options = { temperature: 0.6, num_predict: 192, num_ctx: 4096 } as const
const host = 'http://127.0.0.1:11434'

async function request(path: string, payload?: object): Promise<unknown> {
  const response = await fetch(host + '/api/' + path, {
    method: payload ? 'POST' : 'GET',
    body: payload ? JSON.stringify(payload) : undefined,
    headers: { 'Content-Type': 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(120_000),
  })
  if (!response.ok) throw new Error(`Ollama /api/${path}: HTTP ${response.status}. Is the model installed with tool support?`)
  return response.json()
}

export function messages(history: readonly Exchange[]) {
  return [
    { role: 'system', content: system },
    { role: 'user', content: task },
    ...history.flatMap(({ call, reply }) => [
      {
        role: 'assistant',
        content: '',
        tool_calls: [{ function: { name: call.name, arguments: call.args } }],
      },
      { role: 'tool', tool_name: call.name, content: JSON.stringify(reply) },
    ]),
  ]
}

export function readTurn(data: unknown, ms: number): Turn {
  if (!isRecord(data) || data.done !== true || !isRecord(data.message)) throw new Error('Incomplete Ollama response')
  const { eval_count: output, prompt_eval_count: input } = data
  if (typeof input !== 'number' || typeof output !== 'number' ||
      ![input, output].every(n => Number.isSafeInteger(n) && n >= 0)) {
    throw new Error('Ollama did not report valid token usage')
  }
  const calls = data.message.tool_calls ?? []
  if (!Array.isArray(calls)) throw new Error('Unexpected tool call envelope')
  return {
    proposals: calls.map(call => {
      if (!isRecord(call) || !isRecord(call.function)) return null
      return { name: call.function.name, args: call.function.arguments }
    }),
    usage: { input, output, ms },
  }
}

export function ollama(model: string): Decide {
  return (history, seed) => complete(model, messages(history), tools, seed)
}

export async function complete(model: string, conversation: object[], functions: object[], seed: number) {
  const started = performance.now()
  const data = await request('chat', {
    model, tools: functions, messages: conversation, stream: false, think: false,
    options: { ...options, seed },
  })
  return readTurn(data, Math.round(performance.now() - started))
}

export type Model = { name: string; digest: string }

export async function inventory(names: string[]) {
  const tags = await request('tags')
  const release = await request('version')
  if (!isRecord(tags) || !Array.isArray(tags.models) ||
      !isRecord(release) || typeof release.version !== 'string') {
    throw new Error('Unexpected Ollama inventory')
  }
  const selected: Model[] = []
  for (const name of names) {
    const tag: unknown = tags.models.find(m => isRecord(m) && m.name === name)
    if (!isRecord(tag) || typeof tag.digest !== 'string') {
      throw new Error(`Missing local Ollama tag "${name}". Check the complete name in ollama list.`)
    }
    const info = await request('show', { model: name })
    if (!isRecord(info) || info.remote_host || info.remote_model ||
        !Array.isArray(info.capabilities) || !info.capabilities.includes('tools')) {
      throw new Error(`Use a local model with native tool calling: ${name}`)
    }
    selected.push({ name, digest: tag.digest })
  }
  return { version: release.version, models: selected }
}

export async function warm(model: string) {
  await request('chat', { model, stream: false, messages: [], options })
}
