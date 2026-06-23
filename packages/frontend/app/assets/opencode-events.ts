import { artworkPatch } from './artwork-diff.ts'

export interface OpenCodeEvent {
  id: string
  type: string
  properties: Record<string, unknown>
}

export interface ConversationMessage {
  id: string
  type: 'user' | 'assistant'
  content: ConversationPart[]
}

export type ConversationPart =
  | { id: string; type: 'text'; text: string; streaming: boolean }
  | { id: string; type: 'reasoning'; text: string; streaming: boolean }
  | { id: string; type: 'tool'; name: string; status: 'running' | 'completed' | 'error'; text: string; validationError?: string; edit?: { path: string; patch: string; additions?: number; deletions?: number } }

export function parseOpenCodeEvent(value: unknown): OpenCodeEvent | undefined {
  if (!isRecord(value) || typeof value.id !== 'string' || typeof value.type !== 'string' || !isRecord(value.properties)) return
  return { id: value.id, type: value.type, properties: value.properties }
}

export function appendOpenCodeEvent(events: OpenCodeEvent[], event: OpenCodeEvent) {
  return events.some((item) => item.id === event.id) ? events : [...events, event]
}

export function conversationFromEvents(events: OpenCodeEvent[]): ConversationMessage[] {
  let messages: ConversationMessage[] = []
  for (let event of events) {
    let value = event.properties
    if (event.type === 'session.next.prompt.admitted') {
      let prompt = isRecord(value.prompt) ? value.prompt : {}
      if (typeof value.messageID === 'string' && typeof prompt.text === 'string') {
        upsertMessage(messages, { id: value.messageID, type: 'user', content: [{ id: `${value.messageID}:text`, type: 'text', text: prompt.text, streaming: false }] })
      }
      continue
    }
    if (event.type === 'session.next.step.started' && typeof value.assistantMessageID === 'string') {
      upsertMessage(messages, { id: value.assistantMessageID, type: 'assistant', content: [] })
      continue
    }
    let assistantMessageID = typeof value.assistantMessageID === 'string' ? value.assistantMessageID : undefined
    if (!assistantMessageID) continue
    let message = messages.find((item) => item.id === assistantMessageID)
    if (!message) {
      message = { id: assistantMessageID, type: 'assistant', content: [] }
      messages.push(message)
    }
    if (event.type === 'session.next.text.started' && typeof value.textID === 'string') upsertPart(message, { id: partID('text', value.textID), type: 'text', text: '', streaming: true })
    if (event.type === 'session.next.text.delta' && typeof value.textID === 'string' && typeof value.delta === 'string') appendPart(message, value.textID, 'text', value.delta)
    if (event.type === 'session.next.text.ended' && typeof value.textID === 'string' && typeof value.text === 'string') upsertPart(message, { id: partID('text', value.textID), type: 'text', text: value.text, streaming: false })
    if (event.type === 'session.next.reasoning.started' && typeof value.reasoningID === 'string') upsertPart(message, { id: partID('reasoning', value.reasoningID), type: 'reasoning', text: '', streaming: true })
    if (event.type === 'session.next.reasoning.delta' && typeof value.reasoningID === 'string' && typeof value.delta === 'string') appendPart(message, value.reasoningID, 'reasoning', value.delta)
    if (event.type === 'session.next.reasoning.ended' && typeof value.reasoningID === 'string' && typeof value.text === 'string') {
      let reasoningID = value.reasoningID
      upsertPart(message, { id: partID('reasoning', reasoningID), type: 'reasoning', text: value.text, streaming: false })
    }
    if (event.type === 'session.next.tool.called' && typeof value.callID === 'string' && typeof value.tool === 'string') {
      upsertPart(message, { id: partID('tool', value.callID), type: 'tool', name: value.tool, status: 'running', text: toolCallText(value.tool, value.input), edit: value.tool === 'edit' ? editChange(value.input) : undefined })
    }
    if (event.type === 'session.next.tool.progress' && typeof value.callID === 'string') updateTool(message, value.callID, 'running', toolContentText(value.content))
    if (event.type === 'session.next.tool.success' && typeof value.callID === 'string') updateTool(message, value.callID, 'completed', toolContentText(value.content), completedEdit(value.structured), validationError(value.structured))
    if (event.type === 'session.next.tool.failed' && typeof value.callID === 'string') updateTool(message, value.callID, 'error', errorText(value.error))
  }
  return messages
}

function upsertMessage(messages: ConversationMessage[], next: ConversationMessage) {
  let index = messages.findIndex((message) => message.id === next.id)
  if (index === -1) messages.push(next)
  else messages[index] = next
}

function upsertPart(message: ConversationMessage, part: ConversationPart) {
  let index = message.content.findIndex((item) => item.id === part.id)
  if (index === -1) message.content.push(part)
  else message.content[index] = part
}

function appendPart(message: ConversationMessage, id: string, type: 'text' | 'reasoning', text: string) {
  let idForPart = partID(type, id)
  let part = message.content.find((item) => item.id === idForPart)
  if (part && part.type === type) part.text += text
  else message.content.push({ id: idForPart, type, text, streaming: true })
}

function updateTool(message: ConversationMessage, id: string, status: 'running' | 'completed' | 'error', text: string, edit?: { path: string; patch: string; additions?: number; deletions?: number }, warning?: string) {
  let idForPart = partID('tool', id)
  let current = message.content.find((part) => part.id === idForPart)
  let name = current?.type === 'tool' ? current.name : 'tool'
  upsertPart(message, { id: idForPart, type: 'tool', name, status, text: text || (status === 'completed' ? 'Completed' : status === 'error' ? 'Failed' : 'Running'), validationError: warning, edit: edit ?? (current?.type === 'tool' ? current.edit : undefined) })
}

function partID(type: ConversationPart['type'], id: string) {
  return `${type}:${id}`
}

function toolCallText(name: string, input: unknown) {
  if (!isRecord(input)) return `Running ${name}`
  if (typeof input.path === 'string') return `${name === 'read' ? 'Reading' : name === 'write' ? 'Writing' : 'Editing'} ${input.path}`
  return `Running ${name}`
}

function editChange(value: unknown) {
  if (!isRecord(value) || typeof value.oldString !== 'string' || typeof value.newString !== 'string') return
  let path = typeof value.path === 'string' ? value.path : 'artwork.ts'
  return artworkPatch(path, value.oldString, value.newString)
}

function completedEdit(value: unknown) {
  if (!isRecord(value) || typeof value.patch !== 'string') return
  return {
    path: typeof value.path === 'string' ? value.path : 'artwork.ts',
    patch: value.patch,
    additions: typeof value.additions === 'number' ? value.additions : undefined,
    deletions: typeof value.deletions === 'number' ? value.deletions : undefined,
  }
}

function validationError(value: unknown) {
  return isRecord(value) && typeof value.validationError === 'string' ? value.validationError : undefined
}

function toolContentText(value: unknown) {
  if (typeof value === 'string') return value
  if (!Array.isArray(value)) return ''
  return value.flatMap((item) => isRecord(item) && item.type === 'text' && typeof item.text === 'string' ? [item.text] : []).join('\n')
}

function errorText(value: unknown) {
  if (typeof value === 'string') return value
  return isRecord(value) && typeof value.message === 'string' ? value.message : 'Tool failed'
}

export function reasoningSummary(text: string) {
  console.debug('[Fieldnote conversation] Parsing reasoning summary', { text })
  let content = text.trim()
  let match = content.match(/^\*\*([^*\n]+)\*\*(?:\r?\n\r?\n|$)/)
  if (!match) return { title: null, body: content }
  return { title: match[1].trim(), body: content.slice(match[0].length).trimEnd() }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
