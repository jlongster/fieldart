import { describe, expect, test } from 'bun:test'

import { appendOpenCodeEvent, conversationFromEvents, parseOpenCodeEvent, reasoningSummary } from './opencode-events.ts'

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
      { id: 'msg_user', type: 'user', content: [{ id: 'msg_user:text', type: 'text', text: 'Make it blue', streaming: false }] },
      { id: 'msg_assistant', type: 'assistant', content: [{ id: 'text:text_1', type: 'text', text: 'Hello world', streaming: true }] },
    ])
  })

  test('projects tool lifecycle into readable states without raw JSON', () => {
    let events = [
      { id: 'evt_1', type: 'session.next.step.started', properties: { sessionID: 'ses_1', assistantMessageID: 'msg_assistant' } },
      { id: 'evt_2', type: 'session.next.tool.called', properties: { sessionID: 'ses_1', assistantMessageID: 'msg_assistant', callID: 'call_1', tool: 'read', input: { path: 'artwork.ts' } } },
      { id: 'evt_3', type: 'session.next.tool.success', properties: { sessionID: 'ses_1', assistantMessageID: 'msg_assistant', callID: 'call_1', content: [{ type: 'text', text: 'Read artwork.ts' }] } },
    ]
    expect(conversationFromEvents(events)[0]?.content).toEqual([
      { id: 'tool:call_1', type: 'tool', name: 'read', status: 'completed', text: 'Read artwork.ts' },
    ])
  })

  test('preserves exact edit input after the tool completes', () => {
    let patch = '--- artwork.ts\n+++ artwork.ts\n@@ -1 +1 @@\n-const color = red\n+const color = blue\n'
    let events = [
      { id: 'evt_1', type: 'session.next.tool.called', properties: { assistantMessageID: 'msg_1', callID: 'call_1', tool: 'edit', input: { path: 'artwork.ts', oldString: 'red', newString: 'blue' } } },
      { id: 'evt_2', type: 'session.next.tool.success', properties: { assistantMessageID: 'msg_1', callID: 'call_1', structured: { path: 'artwork.ts', patch, additions: 1, deletions: 1 }, content: [{ type: 'text', text: 'Edited artwork.ts successfully' }] } },
    ]
    expect(conversationFromEvents(events)[0]?.content).toEqual([
      { id: 'tool:call_1', type: 'tool', name: 'edit', status: 'completed', text: 'Edited artwork.ts successfully', edit: { path: 'artwork.ts', patch, additions: 1, deletions: 1 } },
    ])
  })

  test('preserves whitespace-only full-file edits from structured output', () => {
    let patch = '--- artwork.ts\n+++ artwork.ts\n@@ -1,3 +1,3 @@\n line\n-  value\n+    value\n end\n'
    let events = [
      { id: 'evt_1', type: 'session.next.tool.called', properties: { assistantMessageID: 'msg_1', callID: 'call_1', tool: 'edit', input: { path: 'artwork.ts', oldString: '  value', newString: '    value' } } },
      { id: 'evt_2', type: 'session.next.tool.success', properties: { assistantMessageID: 'msg_1', callID: 'call_1', structured: { path: 'artwork.ts', patch, additions: 1, deletions: 1 }, content: [] } },
    ]
    expect(conversationFromEvents(events)[0]?.content[0]).toMatchObject({
      status: 'completed',
      edit: { path: 'artwork.ts', patch, additions: 1, deletions: 1 },
    })
  })

  test('keeps validation failures on successful edit results as warnings', () => {
    let patch = '--- artwork.ts\n+++ artwork.ts\n@@ -1 +1 @@\n-zigzag()\n+circle()\n'
    let events = [
      { id: 'evt_1', type: 'session.next.tool.called', properties: { assistantMessageID: 'msg_1', callID: 'call_1', tool: 'edit', input: { path: 'artwork.ts', oldString: 'zigzag()', newString: 'circle()' } } },
      { id: 'evt_2', type: 'session.next.tool.success', properties: { assistantMessageID: 'msg_1', callID: 'call_1', structured: { path: 'artwork.ts', patch, additions: 1, deletions: 1, validationError: 'circle is not defined' }, content: [{ type: 'text', text: 'The edit was applied, but artwork.ts failed validation: circle is not defined' }] } },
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
      { id: 'evt_1', type: 'session.next.tool.called', properties: { assistantMessageID: 'msg_1', callID: 'call_1', tool: 'edit', input: { path: 'artwork.ts', oldString: 'import {\n  zigzag,\n} from "@fieldnote/art"', newString: 'import {\n  circle,\n} from "@fieldnote/art"' } } },
      { id: 'evt_2', type: 'session.next.tool.failed', properties: { assistantMessageID: 'msg_1', callID: 'call_1', error: { message: 'artwork.ts failed validation: circle is not defined' } } },
    ]
    let part = conversationFromEvents(events)[0]?.content[0]
    expect(part).toMatchObject({ type: 'tool', status: 'error', text: 'artwork.ts failed validation: circle is not defined' })
    expect(part?.type === 'tool' ? part.edit?.patch : '').toContain('-  zigzag,')
    expect(part?.type === 'tool' ? part.edit?.patch : '').toContain('+  circle,')
  })

  test('keeps text, reasoning, and tools separate when provider IDs overlap', () => {
    let events = [
      { id: 'evt_1', type: 'session.next.step.started', properties: { assistantMessageID: 'msg_1' } },
      { id: 'evt_2', type: 'session.next.reasoning.ended', properties: { assistantMessageID: 'msg_1', reasoningID: 'shared', text: 'Thinking' } },
      { id: 'evt_3', type: 'session.next.text.ended', properties: { assistantMessageID: 'msg_1', textID: 'shared', text: 'Final answer' } },
      { id: 'evt_4', type: 'session.next.tool.called', properties: { assistantMessageID: 'msg_1', callID: 'shared', tool: 'read', input: { path: 'artwork.ts' } } },
    ]
    expect(conversationFromEvents(events)[0]?.content).toEqual([
      { id: 'reasoning:shared', type: 'reasoning', text: 'Thinking', streaming: false },
      { id: 'text:shared', type: 'text', text: 'Final answer', streaming: false },
      { id: 'tool:shared', type: 'tool', name: 'read', status: 'running', text: 'Reading artwork.ts' },
    ])
  })

  test('extracts OpenAI reasoning summary titles from leading bold blocks', () => {
    expect(reasoningSummary('**Inspecting the artwork**\n\nReading the current source.')).toEqual({
      title: 'Inspecting the artwork',
      body: 'Reading the current source.',
    })
    expect(reasoningSummary('**Inspecting the artwork**')).toEqual({ title: 'Inspecting the artwork', body: '' })
    expect(reasoningSummary('**Important:** keep this in the body.')).toEqual({ title: null, body: '**Important:** keep this in the body.' })
  })

  test('validates and deduplicates SDK event envelopes', () => {
    let event = parseOpenCodeEvent({ id: 'evt_1', type: 'session.next.step.started', properties: { sessionID: 'ses_1' } })!
    expect(appendOpenCodeEvent([event], event)).toHaveLength(1)
    expect(parseOpenCodeEvent({ type: 'invalid' })).toBeUndefined()
  })
})
