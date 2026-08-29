import { describe, expect, test } from 'bun:test'

import { conversationDisplayItems } from './conversation-display.ts'
import type { ConversationMessage } from './conversation-events.ts'

describe('conversation display grouping', () => {
  test('groups contiguous thoughts and tools across assistant steps', () => {
    let reasoning = { id: 'reasoning:r1', type: 'reasoning' as const, text: 'Think', streaming: false }
    let tool = { id: 'tool:t1', type: 'tool' as const, name: 'read', status: 'completed' as const, text: 'Read' }
    let text = { id: 'text:x1', type: 'text' as const, text: 'Done', streaming: false }
    let messages: ConversationMessage[] = [
      { id: 'msg_1', type: 'assistant', content: [reasoning] },
      { id: 'msg_2', type: 'assistant', content: [tool] },
      { id: 'msg_3', type: 'assistant', content: [text] },
    ]
    expect(conversationDisplayItems(messages)).toEqual([
      {
        id: 'msg_1:reasoning:r1',
        type: 'activity',
        entries: [
          { id: 'msg_1:reasoning:r1', part: reasoning },
          { id: 'msg_2:tool:t1', part: tool },
        ],
      },
      { id: 'msg_3:text:x1', type: 'text', part: text },
    ])
  })

  test('user and assistant text messages split activity groups', () => {
    let messages: ConversationMessage[] = [
      { id: 'msg_a', type: 'assistant', content: [{ id: 'reasoning:r1', type: 'reasoning', text: 'First', streaming: false }] },
      { id: 'msg_u', type: 'user', content: [{ id: 'msg_u:text', type: 'text', text: 'Prompt', streaming: false }] },
      { id: 'msg_b', type: 'assistant', content: [{ id: 'tool:t1', type: 'tool', name: 'edit', status: 'completed', text: 'Edited' }] },
    ]
    expect(conversationDisplayItems(messages).map((item) => item.type)).toEqual(['activity', 'user', 'activity'])
  })
})
