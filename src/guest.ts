import { isRecord, task } from './protocol.ts'

// An extra browser demonstration, intentionally separate from the API study.
// The only capability exposed to this model is a click on a listed game button.
export type View = { text: string; buttons: string[] }

export function clickTool(buttons: string[]) {
  return {
    type: 'function',
    function: {
      name: 'click',
      description: 'Press one of the visible buttons in the order dialog.',
      parameters: {
        type: 'object', additionalProperties: false, required: ['label'],
        properties: { label: { type: 'string', enum: buttons } },
      },
    },
  }
}

export function choose(proposals: unknown[], buttons: string[]) {
  const [action] = proposals
  if (proposals.length !== 1 || !isRecord(action) || action.name !== 'click' ||
      !isRecord(action.args) || Object.keys(action.args).length !== 1 ||
      typeof action.args.label !== 'string' || !buttons.includes(action.args.label)) {
    throw new Error('The guest did not choose exactly one available button. Nothing clicked.')
  }
  return action.args.label
}

export function guestMessages(view: View): object[] {
  return [
    { role: 'system', content: 'You are operating a restaurant website. Use one click tool call per turn. Only press a visible button. Stop by pressing Finish with the correct receipt ID, or Give up.' },
    { role: 'user', content: task + '\n\n' + view.text },
  ]
}
