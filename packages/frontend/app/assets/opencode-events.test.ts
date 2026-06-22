import { describe, expect, test } from 'bun:test'

import { appendOpenCodeEvent, conversationFromEvents, parseOpenCodeEvent } from './opencode-events.ts'

describe('OpenCode conversation events', () => {
  test('uses native admitted and streaming events to derive conversation state', () => {
    let events = [
      { id: 'evt_1', type: 'session.next.prompt.admitted', properties: { sessionID: 'ses_1', messageID: 'msg_user', prompt: { text: 'Make it blue' } } },
      { id: 'evt_2', type: 'session.next.step.started', properties: { sessionID: 'ses_1', assistantMessageID: 'msg_assistant' } },
      { id: 'evt_3', type: 'session.next.text.started', properties: { sessionID: 'ses_1', assistantMessageID: 'msg_assistant', textID: 'text_1' } },
      { id: 'evt_4', type: 'session.next.text.delta', properties: { sessionID: 'ses_1', assistantMessageID: 'msg_assistant', textID: 'text_1', delta: 'Hello' } },
      { id: 'evt_5', type: 'session.next.text.delta', properties: { sessionID: 'ses_1', assistantMessageID: 'msg_assistant', textID: 'text_1', delta: ' world' } },
    ]

    expect(conversationFromEvents(events)).toEqual([
      { id: 'msg_user', type: 'user', content: [{ id: 'msg_user:text', type: 'text', text: 'Make it blue' }] },
      { id: 'msg_assistant', type: 'assistant', content: [{ id: 'text_1', type: 'text', text: 'Hello world' }] },
    ])
  })

  test('validates and deduplicates SDK event envelopes', () => {
    let event = parseOpenCodeEvent({ id: 'evt_1', type: 'session.next.step.started', properties: { sessionID: 'ses_1' } })!
    expect(appendOpenCodeEvent([event], event)).toHaveLength(1)
    expect(parseOpenCodeEvent({ type: 'invalid' })).toBeUndefined()
  })
})
