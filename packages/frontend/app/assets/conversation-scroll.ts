export const conversationBottomThreshold = 40

export function conversationBottomOffset(element: Pick<HTMLElement, 'scrollHeight' | 'scrollTop' | 'clientHeight'>) {
  return Math.max(0, element.scrollHeight - element.scrollTop - element.clientHeight)
}

export function isConversationNearBottom(element: Pick<HTMLElement, 'scrollHeight' | 'scrollTop' | 'clientHeight'>) {
  return conversationBottomOffset(element) <= conversationBottomThreshold
}
