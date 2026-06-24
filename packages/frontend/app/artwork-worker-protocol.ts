import type { StudyParameterDefinition, StudyParameters } from './study-definition.ts'
import type { SampledColor } from './assets/color/artwork-theme.ts'

export interface ArtworkDescriptor {
  id: string
  apiVersion: number
  parameters: Record<string, StudyParameterDefinition>
}

export interface ArtworkTiming {
  evaluationMs: number
  renderMs: number
  marks: number
}

export type ArtworkWorkerRequest =
  | { type: 'initialize'; canvas: OffscreenCanvas; width: number; height: number }
  | { type: 'load'; requestId: number; source: string }
  | { type: 'parameters'; requestId: number; parameters: StudyParameters }
  | { type: 'new-seed'; requestId: number }
  | { type: 'resize'; requestId: number; width: number; height: number }
  | { type: 'capture'; requestId: number }
  | { type: 'export'; requestId: number; width: number; height: number }

export type ArtworkWorkerCommand =
  | { type: 'load'; source: string }
  | { type: 'parameters'; parameters: StudyParameters }
  | { type: 'new-seed' }
  | { type: 'resize'; width: number; height: number }
  | { type: 'capture' }
  | { type: 'export'; width: number; height: number }

export type ArtworkWorkerResponse =
  | { type: 'ready' }
  | { type: 'loaded'; requestId: number; descriptor: ArtworkDescriptor; parameters: StudyParameters; colors: SampledColor[]; timing: ArtworkTiming }
  | { type: 'rendered'; requestId: number; colors: SampledColor[]; timing: ArtworkTiming }
  | { type: 'blob'; requestId: number; blob: Blob }
  | { type: 'error'; requestId?: number; message: string }
