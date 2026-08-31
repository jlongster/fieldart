import { atom, createStore } from 'jotai'

import type { ArtworkDescriptor } from './artwork-worker-protocol.ts'
import type { ConversationEvent } from './assets/conversation-events.ts'
import type { StudyParameters } from './study-definition.ts'

export interface WorkspaceState {
  name: string
  source: string
  parameters: StudyParameters
  definition?: ArtworkDescriptor
  status: string
  showCode: boolean
  conversationEvents: ConversationEvent[]
  conversationStatus: string
  conversationResetting: boolean
  exportLabel: string
  codeStatus: string
  promptText: string
  promptPending: boolean
  canvasGeneration: number
  renderNotice: string
  renderFailed: boolean
  renderProcessing: boolean
  showDebug: boolean
  /** External-agent takeover: the tab is driven over MCP instead of the conversation. */
  externalAgent: boolean
  controlID: string
  controlAgentActive: boolean
  debug: DebugMetrics
}

export interface DebugMetrics {
  operation: string
  evaluationMs: number
  renderMs: number
  totalMs: number
  cssWidth: number
  cssHeight: number
  pixelWidth: number
  pixelHeight: number
  devicePixelRatio: number
  renderQueued: boolean
  renderActive: boolean
  marks: number
}

export const workspaceAtom = atom<WorkspaceState>({
  name: '',
  source: '',
  parameters: {},
  status: 'Preparing study…',
  showCode: false,
  conversationEvents: [],
  conversationStatus: '',
  conversationResetting: false,
  exportLabel: 'Export',
  codeStatus: '',
  promptText: '',
  promptPending: false,
  canvasGeneration: 0,
  renderNotice: '',
  renderFailed: false,
  renderProcessing: false,
  showDebug: false,
  externalAgent: false,
  controlID: '',
  controlAgentActive: false,
  debug: {
    operation: 'Waiting',
    evaluationMs: 0,
    renderMs: 0,
    totalMs: 0,
    cssWidth: 0,
    cssHeight: 0,
    pixelWidth: 0,
    pixelHeight: 0,
    devicePixelRatio: 1,
    renderQueued: false,
    renderActive: false,
    marks: 0,
  },
})

export const workspaceStore = createStore()

export function updateWorkspace(update: Partial<WorkspaceState> | ((state: WorkspaceState) => WorkspaceState)) {
  workspaceStore.set(workspaceAtom, (state) => typeof update === 'function' ? update(state) : { ...state, ...update })
}
