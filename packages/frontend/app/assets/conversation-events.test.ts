import { describe, expect, test } from 'bun:test'

import { appendConversationEvent, conversationFromEvents, conversationRunning, parseConversationEvent, reasoningSummary } from './conversation-events.ts'

describe('conversation events', () => {
  test('derives user and assistant messages from conversation events', () => {
    let events = [
      { id: 'evt_1', type: 'conversation.user', properties: { sessionID: 'ses_1', messageID: 'msg_user', text: 'Make it blue' } },
      { id: 'evt_2', type: 'conversation.assistant', properties: { sessionID: 'ses_1', assistantMessageID: 'msg_assistant' } },
      { id: 'evt_3', type: 'conversation.text', properties: { sessionID: 'ses_1', assistantMessageID: 'msg_assistant', textID: 'text_1', text: 'Hello world' } },
    ]

    expect(conversationFromEvents(events)).toEqual([
      { id: 'msg_user', type: 'user', content: [{ id: 'msg_user:text', type: 'text', text: 'Make it blue', streaming: false }] },
      { id: 'msg_assistant', type: 'assistant', content: [{ id: 'text:text_1', type: 'text', text: 'Hello world', streaming: false }] },
    ])
  })

  test('streams text deltas and finalizes them with the full text', () => {
    let events = [
      { id: 'evt_1', type: 'conversation.assistant', properties: { sessionID: 'ses_1', assistantMessageID: 'msg_1' } },
      { id: 'evt_2', type: 'conversation.text.delta', properties: { sessionID: 'ses_1', assistantMessageID: 'msg_1', textID: 'text_1', delta: 'Hel' } },
      { id: 'evt_3', type: 'conversation.text.delta', properties: { sessionID: 'ses_1', assistantMessageID: 'msg_1', textID: 'text_1', delta: 'lo' } },
    ]
    expect(conversationFromEvents(events)[0]?.content).toEqual([{ id: 'text:text_1', type: 'text', text: 'Hello', streaming: true }])
    let finalized = [...events, { id: 'evt_4', type: 'conversation.text', properties: { sessionID: 'ses_1', assistantMessageID: 'msg_1', textID: 'text_1', text: 'Hello world' } }]
    expect(conversationFromEvents(finalized)[0]?.content).toEqual([{ id: 'text:text_1', type: 'text', text: 'Hello world', streaming: false }])
  })

  test('streams reasoning into a collapsed part and finalizes it', () => {
    let events = [
      { id: 'evt_1', type: 'conversation.assistant', properties: { sessionID: 'ses_1', assistantMessageID: 'msg_1' } },
      { id: 'evt_2', type: 'conversation.reasoning.delta', properties: { assistantMessageID: 'msg_1', reasoningID: 'rsn_1', delta: 'Consider ' } },
      { id: 'evt_3', type: 'conversation.reasoning.delta', properties: { assistantMessageID: 'msg_1', reasoningID: 'rsn_1', delta: 'the palette.' } },
    ]
    expect(conversationFromEvents(events)[0]?.content).toEqual([{ id: 'reasoning:rsn_1', type: 'reasoning', text: 'Consider the palette.', streaming: true }])
    let finalized = [...events, { id: 'evt_4', type: 'conversation.reasoning', properties: { assistantMessageID: 'msg_1', reasoningID: 'rsn_1', text: 'Consider the palette.' } }]
    expect(conversationFromEvents(finalized)[0]?.content).toEqual([{ id: 'reasoning:rsn_1', type: 'reasoning', text: 'Consider the palette.', streaming: false }])
  })

  test('labels set_parameters tool calls with the changed keys', () => {
    let events = [
      { id: 'evt_1', type: 'conversation.tool.called', properties: { assistantMessageID: 'msg_1', callID: 'call_1', tool: 'set_parameters', input: { type: 'set_parameters', changes: { barCount: 9, foreground: 'red' } } } },
      { id: 'evt_2', type: 'conversation.tool.success', properties: { assistantMessageID: 'msg_1', callID: 'call_1', content: 'Parameters updated' } },
    ]
    expect(conversationFromEvents(events)[0]?.content[0]).toMatchObject({ type: 'tool', name: 'set_parameters', status: 'completed', text: 'Parameters updated' })
  })

  test('projects tool lifecycle into readable states without raw JSON', () => {
    let events = [
      { id: 'evt_1', type: 'conversation.assistant', properties: { sessionID: 'ses_1', assistantMessageID: 'msg_assistant' } },
      { id: 'evt_2', type: 'conversation.tool.called', properties: { sessionID: 'ses_1', assistantMessageID: 'msg_assistant', callID: 'call_1', tool: 'read', input: { path: 'artwork.js' } } },
      { id: 'evt_3', type: 'conversation.tool.success', properties: { sessionID: 'ses_1', assistantMessageID: 'msg_assistant', callID: 'call_1', content: 'Read artwork.js' } },
    ]
    expect(conversationFromEvents(events)[0]?.content).toEqual([
      { id: 'tool:call_1', type: 'tool', name: 'read', status: 'completed', text: 'Read artwork.js' },
    ])
  })

  test('preserves exact edit input after the tool completes', () => {
    let patch = '--- artwork.js\n+++ artwork.js\n@@ -1 +1 @@\n-const color = red\n+const color = blue\n'
    let events = [
      { id: 'evt_1', type: 'conversation.tool.called', properties: { assistantMessageID: 'msg_1', callID: 'call_1', tool: 'edit', input: { path: 'artwork.js', oldString: 'red', newString: 'blue' } } },
      { id: 'evt_2', type: 'conversation.tool.success', properties: { assistantMessageID: 'msg_1', callID: 'call_1', structured: { path: 'artwork.js', patch, additions: 1, deletions: 1 }, content: 'Edited artwork.js successfully' } },
    ]
    expect(conversationFromEvents(events)[0]?.content).toEqual([
      { id: 'tool:call_1', type: 'tool', name: 'edit', status: 'completed', text: 'Edited artwork.js successfully', edit: { path: 'artwork.js', patch, additions: 1, deletions: 1 } },
    ])
  })

  test('keeps validation failures on successful edit results as warnings', () => {
    let patch = '--- artwork.js\n+++ artwork.js\n@@ -1 +1 @@\n-zigzag()\n+circle()\n'
    let events = [
      { id: 'evt_1', type: 'conversation.tool.called', properties: { assistantMessageID: 'msg_1', callID: 'call_1', tool: 'edit', input: { path: 'artwork.js', oldString: 'zigzag()', newString: 'circle()' } } },
      { id: 'evt_2', type: 'conversation.tool.success', properties: { assistantMessageID: 'msg_1', callID: 'call_1', structured: { path: 'artwork.js', patch, additions: 1, deletions: 1, validationError: 'circle is not defined' }, content: 'The edit was applied, but artwork.js failed validation: circle is not defined' } },
    ]
    expect(conversationFromEvents(events)[0]?.content[0]).toMatchObject({
      type: 'tool',
      status: 'completed',
      validationError: 'circle is not defined',
      edit: { patch },
    })
  })

  test('generates a valid attempted diff when an edit fails before structured output', () => {
    let events = [
      { id: 'evt_1', type: 'conversation.tool.called', properties: { assistantMessageID: 'msg_1', callID: 'call_1', tool: 'edit', input: { path: 'artwork.js', oldString: 'import {\n  zigzag,\n} from "@fieldnote/art"', newString: 'import {\n  circle,\n} from "@fieldnote/art"' } } },
      { id: 'evt_2', type: 'conversation.tool.failed', properties: { assistantMessageID: 'msg_1', callID: 'call_1', error: 'artwork.js failed validation: circle is not defined' } },
    ]
    let part = conversationFromEvents(events)[0]?.content[0]
    expect(part).toMatchObject({ type: 'tool', status: 'error', text: 'artwork.js failed validation: circle is not defined' })
    expect(part?.type === 'tool' ? part.edit?.patch : '').toContain('-  zigzag,')
    expect(part?.type === 'tool' ? part.edit?.patch : '').toContain('+  circle,')
  })

  test('keeps text and tools separate when IDs overlap', () => {
    let events = [
      { id: 'evt_1', type: 'conversation.assistant', properties: { assistantMessageID: 'msg_1' } },
      { id: 'evt_2', type: 'conversation.text', properties: { assistantMessageID: 'msg_1', textID: 'shared', text: 'Final answer' } },
      { id: 'evt_3', type: 'conversation.tool.called', properties: { assistantMessageID: 'msg_1', callID: 'shared', tool: 'read', input: { path: 'artwork.js' } } },
    ]
    expect(conversationFromEvents(events)[0]?.content).toEqual([
      { id: 'text:shared', type: 'text', text: 'Final answer', streaming: false },
      { id: 'tool:shared', type: 'tool', name: 'read', status: 'running', text: 'Reading artwork.js' },
    ])
  })

  test('extracts reasoning summary titles from leading bold blocks', () => {
    expect(reasoningSummary('**Inspecting the artwork**\n\nReading the current source.')).toEqual({
      title: 'Inspecting the artwork',
      body: 'Reading the current source.',
    })
    expect(reasoningSummary('**Inspecting the artwork**')).toEqual({ title: 'Inspecting the artwork', body: '' })
    expect(reasoningSummary('**Important:** keep this in the body.')).toEqual({ title: null, body: '**Important:** keep this in the body.' })
  })

  test('validates and deduplicates event envelopes', () => {
    let event = parseConversationEvent({ id: 'evt_1', type: 'conversation.assistant', properties: { sessionID: 'ses_1', assistantMessageID: 'msg_1' } })!
    expect(appendConversationEvent([event], event)).toHaveLength(1)
    expect(parseConversationEvent({ type: 'invalid' })).toBeUndefined()
  })

  test('derives the running state from the event log', () => {
    let user = { id: 'evt_1', type: 'conversation.user', properties: {} }
    let completed = { id: 'evt_2', type: 'conversation.completed', properties: {} }
    let failed = { id: 'evt_3', type: 'conversation.failed', properties: {} }
    expect(conversationRunning([])).toBe(false)
    expect(conversationRunning([user])).toBe(true)
    expect(conversationRunning([user, completed])).toBe(false)
    expect(conversationRunning([user, failed])).toBe(false)
    expect(conversationRunning([user, completed, { ...user, id: 'evt_4' }])).toBe(true)
  })
})
