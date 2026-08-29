import { atom, createStore } from 'jotai'

import type { ArtworkDescriptor } from './artwork-worker-protocol.ts'
import type { ConversationEvent } from './assets/conversation-events.ts'
import { defaultThemeConfiguration, emptyThemeColorOverrides, type ThemeColorOverrides, type ThemeConfiguration } from './assets/color/artwork-theme.ts'
import type { StudyParameters } from './study-definition.ts'

export interface WorkspaceState {
  name: string
  source: string
  parameters: StudyParameters
  definition?: ArtworkDescriptor
  status: string
  showCode: boolean
  showConversation: boolean
  showColors: boolean
  conversationEvents: ConversationEvent[]
  conversationStatus: string
  conversationResetting: boolean
  themeMode: 'light' | 'dark'
  themeTemperature: number
  themeChroma: number
  themeChromaFactor: number
  themeTintAmount: number
  themeBaseVariables: Record<string, string>
  themeVariables: Record<string, string>
  themeConfiguration: ThemeConfiguration
  themeColorOverrides: ThemeColorOverrides
  exportLabel: string
  editingName: boolean
  draftName: string
  codeStatus: string
  promptText: string
  promptPending: boolean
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
  showConversation: false,
  showColors: false,
  conversationEvents: [],
  conversationStatus: '',
  conversationResetting: false,
  themeMode: 'light',
  themeTemperature: 0,
  themeChroma: 0,
  themeChromaFactor: 0,
  themeTintAmount: 0,
  themeBaseVariables: {},
  themeVariables: {},
  themeConfiguration: structuredClone(defaultThemeConfiguration),
  themeColorOverrides: structuredClone(emptyThemeColorOverrides),
  exportLabel: 'Export',
  editingName: false,
  draftName: '',
  codeStatus: '',
  promptText: '',
  promptPending: false,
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
