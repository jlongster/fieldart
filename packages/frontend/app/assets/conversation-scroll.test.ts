import { describe, expect, test } from 'bun:test'

import { conversationBottomOffset, isConversationNearBottom } from './conversation-scroll.ts'

describe('conversation scrolling', () => {
  test('treats positions within forty pixels as pinned', () => {
    expect(isConversationNearBottom({ scrollHeight: 1000, scrollTop: 560, clientHeight: 400 })).toBe(true)
    expect(isConversationNearBottom({ scrollHeight: 1000, scrollTop: 559, clientHeight: 400 })).toBe(false)
  })

  test('clamps overscroll at the bottom', () => {
    expect(conversationBottomOffset({ scrollHeight: 500, scrollTop: 120, clientHeight: 400 })).toBe(0)
  })
})
