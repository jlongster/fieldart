export interface OpenCodeEvent {
  id: string
  type: string
  properties: Record<string, unknown>
}

export interface ConversationMessage {
  id: string
  type: 'user' | 'assistant'
  content: Array<{ id: string; type: string; text: string }>
}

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
        upsertMessage(messages, { id: value.messageID, type: 'user', content: [{ id: `${value.messageID}:text`, type: 'text', text: prompt.text }] })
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
    if (event.type === 'session.next.text.started' && typeof value.textID === 'string') upsertPart(message, value.textID, 'text', '')
    if (event.type === 'session.next.text.delta' && typeof value.textID === 'string' && typeof value.delta === 'string') appendPart(message, value.textID, 'text', value.delta)
    if (event.type === 'session.next.text.ended' && typeof value.textID === 'string' && typeof value.text === 'string') upsertPart(message, value.textID, 'text', value.text)
    if (event.type === 'session.next.reasoning.started' && typeof value.reasoningID === 'string') upsertPart(message, value.reasoningID, 'reasoning', '')
    if (event.type === 'session.next.reasoning.delta' && typeof value.reasoningID === 'string' && typeof value.delta === 'string') appendPart(message, value.reasoningID, 'reasoning', value.delta)
    if (event.type === 'session.next.reasoning.ended' && typeof value.reasoningID === 'string' && typeof value.text === 'string') upsertPart(message, value.reasoningID, 'reasoning', value.text)
    if (event.type === 'session.next.tool.called' && typeof value.callID === 'string' && typeof value.tool === 'string') upsertPart(message, value.callID, 'tool', `${value.tool}\n${stringify(value.input)}`)
    if (event.type === 'session.next.tool.success' && typeof value.callID === 'string') upsertPart(message, value.callID, 'tool', stringify(value.content))
    if (event.type === 'session.next.tool.failed' && typeof value.callID === 'string') upsertPart(message, value.callID, 'tool', stringify(value.error))
  }
  return messages
}

function upsertMessage(messages: ConversationMessage[], next: ConversationMessage) {
  let index = messages.findIndex((message) => message.id === next.id)
  if (index === -1) messages.push(next)
  else messages[index] = next
}

function upsertPart(message: ConversationMessage, id: string, type: string, text: string) {
  let index = message.content.findIndex((part) => part.id === id)
  let part = { id, type, text }
  if (index === -1) message.content.push(part)
  else message.content[index] = part
}

function appendPart(message: ConversationMessage, id: string, type: string, text: string) {
  let part = message.content.find((item) => item.id === id)
  if (part) part.text += text
  else message.content.push({ id, type, text })
}

function stringify(value: unknown) {
  if (typeof value === 'string') return value
  try { return JSON.stringify(value, null, 2) ?? String(value) } catch { return String(value) }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
