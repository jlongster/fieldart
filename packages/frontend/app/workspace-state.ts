import { atom, createStore } from 'jotai'

import type { ArtworkDescriptor } from './artwork-worker-protocol.ts'
import type { OpenCodeEvent } from './assets/opencode-events.ts'
import type { StudyParameters, StudyParameterValue } from './study-definition.ts'

export interface PromptChangeLogEntry {
  id: string
  createdAt: number
  instruction: string
  source?: { before: string; after: string }
  parameters: Array<{ name: string; before?: StudyParameterValue; after: StudyParameterValue }>
}

export interface WorkspaceState {
  name: string
  source: string
  parameters: StudyParameters
  definition?: ArtworkDescriptor
  status: string
  showCode: boolean
  showLog: boolean
  showConversation: boolean
  conversationEvents: OpenCodeEvent[]
  conversationStatus: string
  themeMode: 'light' | 'dark'
  exportLabel: string
  editingName: boolean
  draftName: string
  codeStatus: string
  promptText: string
  promptPending: boolean
  promptLog: PromptChangeLogEntry[]
  canvasGeneration: number
  renderNotice: string
  renderFailed: boolean
  renderProcessing: boolean
  showDebug: boolean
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
  showLog: false,
  showConversation: false,
  conversationEvents: [],
  conversationStatus: '',
  themeMode: 'light',
  exportLabel: 'Export',
  editingName: false,
  draftName: '',
  codeStatus: '',
  promptText: '',
  promptPending: false,
  promptLog: [],
  canvasGeneration: 0,
  renderNotice: '',
  renderFailed: false,
  renderProcessing: false,
  showDebug: false,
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
