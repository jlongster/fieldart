import type { ConversationMessage, ConversationPart } from './conversation-events.ts'

export type ConversationActivityPart = Extract<ConversationPart, { type: 'reasoning' | 'tool' }>

export type ConversationDisplayItem =
  | { id: string; type: 'user'; message: ConversationMessage }
  | { id: string; type: 'text'; part: Extract<ConversationPart, { type: 'text' }> }
  | { id: string; type: 'activity'; entries: Array<{ id: string; part: ConversationActivityPart }> }

export function conversationDisplayItems(messages: ConversationMessage[]) {
  let items: ConversationDisplayItem[] = []
  for (let message of messages) {
    if (message.type === 'user') {
      items.push({ id: message.id, type: 'user', message })
      continue
    }
    for (let part of message.content) {
      let id = `${message.id}:${part.id}`
      if (part.type === 'text') {
        items.push({ id, type: 'text', part })
        continue
      }
      let previous = items.at(-1)
      if (previous?.type === 'activity') {
        previous.entries.push({ id, part })
        continue
      }
      items.push({ id, type: 'activity', entries: [{ id, part }] })
    }
  }
  return items
}
