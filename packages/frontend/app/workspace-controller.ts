import { flushSync } from 'react-dom'

import { abortArtworkSession, artworkBackendURL, createArtworkSession, requestArtworkEdit } from './assets/artwork-prompt.ts'
import { artworkSession, clearArtworkSession, reconcileArtworkSession, storeArtworkSession, updateArtworkSessionSource } from './assets/artwork-session.ts'
import type { ArtworkWorkerCommand, ArtworkWorkerRequest, ArtworkWorkerResponse } from './artwork-worker-protocol.ts'
import { randomUUID } from './random-uuid.ts'
import { blankStudySource, blankStudyUrl } from './assets/builtin-study-sources.ts'
import { createCodeMirrorInspector, type CodeMirrorInspector } from './assets/code-mirror-inspector.ts'
import { formatArtworkSource } from './assets/code-inspector.ts'
import { applyArtworkFileRequest, parseArtworkFileRequest } from './assets/artwork-file.ts'
import { encodeArtworkScreenshot } from './assets/artwork-screenshot.ts'
import { artworkPatch } from './assets/artwork-diff.ts'
import { isConversationNearBottom } from './assets/conversation-scroll.ts'
import { SerialQueue } from './assets/serial-queue.ts'
import { appendConversationEvent, conversationRunning, parseConversationEvent } from './assets/conversation-events.ts'
import { decodeSource, encodeSource, isCompressedSource } from './assets/source-codec.ts'
import { getScreenPixelRatio, observeScreenPixelRatio, resolveScreenResolution } from './assets/screen-resolution.ts'
import { coercePromptParameter, validatePromptParameter, type StudyParameterDefinition, type StudyParameters } from './study-definition.ts'
import { updateWorkspace, workspaceAtom, workspaceStore } from './workspace-state.ts'

const slowRenderMs = 2_000
const renderTimeoutMs = 10_000
const parameterDebounceMs = 5

interface PendingRequest {
  kind: 'load' | 'parameters' | 'resize' | 'capture' | 'export'
  resolve: (response: ArtworkWorkerResponse) => void
  reject: (error: Error) => void
  slowTimer: ReturnType<typeof setTimeout>
  warningTimer: ReturnType<typeof setTimeout>
}

class WorkspaceController {
  private started = false
  private generation = 0
  private requestId = 0
  private worker?: Worker
  private workerReady?: Promise<void>
  private canvas?: HTMLCanvasElement
  private loadedSource?: string
  private pending = new Map<number, PendingRequest>()
  private queuedParameters?: StudyParameters
  private parameterRenderActive = false
  private workerWaiters: Array<() => void> = []
  private viewport?: HTMLElement
  private resizeObserver?: ResizeObserver
  private screenAbort?: AbortController
  private pixelRatio = 1
  private codeInspector?: CodeMirrorInspector
  private parameterTimer?: ReturnType<typeof setTimeout>
  private promptAbort?: AbortController
  private promptPreviousSource?: string
  private conversationSocket?: WebSocket
  private conversationReady?: Promise<void>
  private conversationSessionID?: string
  private conversationReconnect?: ReturnType<typeof setTimeout>
  private conversationPingTimer?: ReturnType<typeof setInterval>
  private conversationList?: HTMLElement
  private conversationContent?: HTMLElement
  private conversationScrollObserver?: ResizeObserver
  private conversationPinned = true
  private readonly artworkToolQueue = new SerialQueue()
  /**
   * True when the model's knowledge of artwork.js may be stale: any source
   * change outside the AI tool path. Starts true so restored sessions
   * re-anchor on their first prompt.
   */
  private sourceDirty = true
  /** True when parameter values changed since the model last saw them. */
  private parametersDirty = false
  private readonly onPopState = () => { this.loadLocation() }
  private readonly onConversationScroll = () => {
    if (this.conversationList) this.conversationPinned = isConversationNearBottom(this.conversationList)
  }

  start() {
    if (this.started) return
    this.started = true
    addEventListener('popstate', this.onPopState)
    this.loadLocation()
  }

  private loadLocation() {
    let url = new URL(location.href)
    let value = url.searchParams.get('source')
    if (!value) {
      history.replaceState(null, '', blankStudyUrl(location.origin))
      url = new URL(location.href)
      value = url.searchParams.get('source')!
    }
    if (!isCompressedSource(value)) {
      url.searchParams.set('source', encodeSource(value))
      history.replaceState(null, '', url)
      value = url.searchParams.get('source')!
    }
    let source = decodeSource(value)
    reconcileArtworkSession(source)
    this.replaceSource(source, url.searchParams.get('name') ?? '', false)
    // The conversation panel is always visible; reconnect a restored session.
    let sessionID = artworkSession(source)
    if (sessionID) this.connectConversation(sessionID).catch(() => {})
  }

  stop() {
    this.generation++
    this.started = false
    removeEventListener('popstate', this.onPopState)
    this.codeInspector?.destroy()
    this.codeInspector = undefined
    this.resizeObserver?.disconnect()
    this.screenAbort?.abort()
    this.promptAbort?.abort()
    this.disconnectConversation()
    this.setConversationList(null)
    this.setConversationContent(null)
    clearTimeout(this.parameterTimer)
    this.parameterTimer = undefined
    this.disposeWorker(new Error('Rendering stopped'))
    this.canvas = undefined
    this.viewport = undefined
  }

  setCanvas = (canvas: HTMLCanvasElement | null) => {
    if (!canvas) {
      this.canvas = undefined
      return
    }
    if (this.canvas === canvas) return
    this.canvas = canvas
    this.createWorker(canvas)
    for (let resolve of this.workerWaiters.splice(0)) resolve()
    this.resizePreview()
  }

  setViewport = (viewport: HTMLElement | null) => {
    this.resizeObserver?.disconnect()
    this.screenAbort?.abort()
    this.viewport = viewport ?? undefined
    if (!viewport) return
    this.pixelRatio = getScreenPixelRatio()
    this.resizeObserver = new ResizeObserver(() => this.resizePreview())
    this.resizeObserver.observe(viewport)
    this.screenAbort = new AbortController()
    observeScreenPixelRatio((ratio) => { this.pixelRatio = ratio; this.resizePreview() }, this.screenAbort.signal)
    this.resizePreview()
  }

  setConversationList = (element: HTMLElement | null) => {
    if (this.conversationList === element) return
    this.conversationList?.removeEventListener('scroll', this.onConversationScroll)
    this.conversationList = element ?? undefined
    this.conversationPinned = true
    element?.addEventListener('scroll', this.onConversationScroll, { passive: true })
    this.observeConversationScroll()
  }

  setConversationContent = (element: HTMLElement | null) => {
    if (this.conversationContent === element) return
    this.conversationContent = element ?? undefined
    this.observeConversationScroll()
  }

  private observeConversationScroll() {
    this.conversationScrollObserver?.disconnect()
    this.conversationScrollObserver = undefined
    if (!this.conversationList || !this.conversationContent) return
    this.conversationScrollObserver = new ResizeObserver(() => this.scrollConversationToBottom())
    this.conversationScrollObserver.observe(this.conversationList)
    this.conversationScrollObserver.observe(this.conversationContent)
    this.scrollConversationToBottom()
  }

  private scrollConversationToBottom() {
    if (!this.conversationPinned || !this.conversationList) return
    this.conversationList.scrollTop = this.conversationList.scrollHeight
  }

  mountCodeMirror(parent: HTMLElement) {
    this.codeInspector?.destroy()
    let state = workspaceStore.get(workspaceAtom)
    this.codeInspector = createCodeMirrorInspector({
      parent,
      source: state.source,
      studyName: state.name || state.definition?.id || 'Untitled study',
      url: location.href,
      onStatus: (message) => updateWorkspace({ codeStatus: message }),
      onRun: () => { this.runDraft() },
    })
  }

  unmountCodeMirror() { this.codeInspector?.destroy(); this.codeInspector = undefined }

  toggleCode() {
    let show = !workspaceStore.get(workspaceAtom).showCode
    flushSync(() => updateWorkspace({ showCode: show, codeStatus: '' }))
  }

  /** Download a JSON debug dump of the current session for troubleshooting. */
  exportSession() {
    let state = workspaceStore.get(workspaceAtom)
    let sessionID = artworkSession(state.source)
    let payload = {
      exportedAt: new Date().toISOString(),
      sessionID: sessionID ?? null,
      url: location.href,
      name: state.name,
      definitionID: state.definition?.id ?? null,
      source: state.source,
      parameters: state.parameters,
      status: state.status,
      renderNotice: state.renderNotice,
      renderFailed: state.renderFailed,
      renderProcessing: state.renderProcessing,
      promptPending: state.promptPending,
      conversationStatus: state.conversationStatus,
      conversationResetting: state.conversationResetting,
      sourceDirty: this.sourceDirty,
      parametersDirty: this.parametersDirty,
      conversationSocketOpen: this.conversationSocket?.readyState === WebSocket.OPEN,
      userAgent: navigator.userAgent,
      events: state.conversationEvents,
    }
    let blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
    let link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = `fieldart-session-${sessionID ?? 'no-session'}-${new Date().toISOString().replaceAll(':', '-')}.json`
    link.click()
    URL.revokeObjectURL(link.href)
  }

  async resetConversation() {
    let state = workspaceStore.get(workspaceAtom)
    if (state.conversationResetting) return
    let previousSessionID = artworkSession(state.source)
    this.promptAbort?.abort()
    if (previousSessionID && state.promptPending) {
      await abortArtworkSession({ sessionID: previousSessionID }).catch((error) => {
        console.error('[Fieldnote conversation] Could not stop the previous session before reset', { previousSessionID, error })
      })
    }
    updateWorkspace({ conversationResetting: true, conversationEvents: [], conversationStatus: 'Resetting…', promptPending: false, renderProcessing: false })
    try {
      let sessionID = await createArtworkSession()
      let source = workspaceStore.get(workspaceAtom).source
      storeArtworkSession(sessionID, source)
      this.conversationPinned = true
      await this.connectConversation(sessionID)
      updateWorkspace({ conversationStatus: '' })
    } catch (error) {
      updateWorkspace({ conversationStatus: error instanceof Error ? `Reset failed: ${error.message}` : 'Reset failed.' })
    } finally {
      updateWorkspace({ conversationResetting: false })
    }
  }

  toggleDebug() {
    updateWorkspace((state) => ({ ...state, showDebug: !state.showDebug }))
  }

  async replaceSource(source: string, name?: string, updateUrl = true, markDirty = true) {
    if (markDirty) this.sourceDirty = true
    clearTimeout(this.parameterTimer)
    this.parameterTimer = undefined
    let generation = ++this.generation
    this.queuedParameters = undefined
    if (this.viewport) this.viewport.dataset.ready = 'false'
    updateWorkspace({ source, name: name || workspaceStore.get(workspaceAtom).name, status: 'Evaluating source…', renderNotice: 'Evaluating artwork…', renderFailed: false, renderProcessing: true })
    this.codeInspector?.setSource(source)
    try {
      let result = await this.request({ type: 'load', source }, 'load')
      if (generation !== this.generation || result.type !== 'loaded') return false
      let resolvedName = name || result.descriptor.id
      updateWorkspace({
        name: resolvedName,
        source,
        parameters: result.parameters,
        definition: result.descriptor,
        status: 'URL source preview · Not saved',
        renderNotice: '',
        renderFailed: false,
        renderProcessing: false,
      })
      if (this.viewport) this.viewport.dataset.ready = 'true'
      document.title = `Study: ${resolvedName}`
      this.codeInspector?.setSource(source)
      if (updateUrl) {
        let url = new URL(location.href)
        url.searchParams.set('source', encodeSource(source))
        url.searchParams.set('name', resolvedName)
        history.pushState(null, '', url)
      }
      return true
    } catch (error) {
      if (generation !== this.generation) return false
      let message = error instanceof Error ? error.message : 'Unknown error'
      updateWorkspace((state) => ({
        ...state,
        status: `Preview failed: ${message}`,
        renderNotice: state.renderFailed ? state.renderNotice : message,
        renderFailed: true,
        renderProcessing: false,
      }))
      return false
    }
  }

  async setParameters(parameters: StudyParameters) {
    this.parametersDirty = true
    if (this.viewport) this.viewport.dataset.ready = 'false'
    updateWorkspace({ parameters, renderNotice: 'Rendering changes…', renderFailed: false, renderProcessing: true })
    this.queuedParameters = parameters
    updateWorkspace((state) => ({ ...state, debug: { ...state.debug, renderQueued: this.parameterRenderActive, renderActive: true } }))
    if (!this.parameterRenderActive) this.drainParameterRenders()
  }

  /** Apply a model-requested parameter change. Throws with a message on failure. */
  private async applyModelParameters(changes: Record<string, string | number | boolean>) {
    let state = workspaceStore.get(workspaceAtom)
    let definitions = state.definition?.parameters ?? {}
    let previous = state.parameters
    let coerced: StudyParameters = {}
    for (let [key, value] of Object.entries(changes)) {
      let next = coercePromptParameter(value, definitions[key])
      validatePromptParameter(key, next, definitions[key])
      coerced[key] = next
    }
    let parameters = { ...previous, ...coerced }
    if (this.viewport) this.viewport.dataset.ready = 'false'
    updateWorkspace({ renderNotice: 'Applying parameter changes…', renderFailed: false, renderProcessing: true })
    try {
      let result = await this.request({ type: 'parameters', parameters }, 'parameters')
      if (result.type !== 'rendered') throw new Error('Parameter changes were not rendered')
      updateWorkspace({ parameters, renderNotice: '', renderFailed: false, renderProcessing: false })
      if (this.viewport) this.viewport.dataset.ready = 'true'
      this.parametersDirty = false
      return { message: 'Parameters updated', parameters: { ...parameters } }
    } catch (error) {
      await this.request({ type: 'parameters', parameters: previous }, 'parameters').catch(() => {})
      updateWorkspace({ parameters: previous, renderNotice: '', renderFailed: false, renderProcessing: false })
      if (this.viewport) this.viewport.dataset.ready = 'true'
      throw error instanceof Error ? error : new Error('Parameter changes failed')
    }
  }

  setParameter(key: string, value: string | number | boolean) {
    let parameters = { ...workspaceStore.get(workspaceAtom).parameters, [key]: value }
    if (this.viewport) this.viewport.dataset.ready = 'false'
    updateWorkspace({ parameters, renderNotice: 'Rendering changes…', renderFailed: false, renderProcessing: true })
    clearTimeout(this.parameterTimer)
    this.parameterTimer = setTimeout(() => {
      this.parameterTimer = undefined
      this.setParameters(parameters)
    }, parameterDebounceMs)
  }

  getParameter(key: string) {
    return workspaceStore.get(workspaceAtom).parameters[key]
  }

  async newSeed() {
    let generation = ++this.generation
    if (this.viewport) this.viewport.dataset.ready = 'false'
    updateWorkspace({ renderNotice: 'Generating a new seed…', renderFailed: false, renderProcessing: true })
    try {
      await this.request({ type: 'new-seed' }, 'parameters')
      if (generation !== this.generation) return
      if (this.viewport) this.viewport.dataset.ready = 'true'
      updateWorkspace({ renderNotice: '', renderFailed: false, renderProcessing: false })
    } catch { /* timeout and render errors are already visible */ }
  }

  async formatSource() {
    updateWorkspace({ codeStatus: 'Formatting…' })
    try {
      let formatted = await formatArtworkSource(this.codeInspector?.getSource() ?? workspaceStore.get(workspaceAtom).source)
      this.codeInspector?.setSource(formatted)
      updateWorkspace({ codeStatus: 'Formatted draft · Run to apply' })
    } catch (error) {
      updateWorkspace({ codeStatus: error instanceof Error ? `Format failed: ${error.message}` : 'Format failed' })
    }
  }

  async runDraft() {
    let source = this.codeInspector?.getSource() ?? workspaceStore.get(workspaceAtom).source
    updateWorkspace({ codeStatus: 'Running…' })
    await this.replaceSource(source)
    let state = workspaceStore.get(workspaceAtom)
    updateWorkspace({ codeStatus: state.status.startsWith('Preview failed') ? state.status : 'Running' })
  }

  async promptArtwork() {
    let state = workspaceStore.get(workspaceAtom)
    let instruction = state.promptText.trim()
    if (!instruction || state.promptPending) return
    if (!state.definition) {
      updateWorkspace({ renderNotice: 'Artwork is still loading.', renderFailed: true, renderProcessing: false })
      return
    }
    let previousSource = state.source
    let requestID = randomUUID()
    this.promptAbort?.abort()
    let abort = new AbortController()
    this.promptAbort = abort
    this.promptPreviousSource = previousSource
    console.info('[Fieldnote prompt] Prompt started', {
      requestID,
      instruction,
      artwork: state.name || state.definition?.id,
      currentSourceLength: previousSource.length,
    })
    updateWorkspace({ promptText: '', promptPending: true, renderNotice: 'Preparing artwork session…', renderFailed: false, renderProcessing: true })
    try {
      let sessionID = artworkSession(previousSource)
      if (!sessionID) {
        updateWorkspace({ renderNotice: 'Creating artwork session…', renderFailed: false, renderProcessing: true })
        sessionID = await createArtworkSession({ signal: abort.signal })
        storeArtworkSession(sessionID, previousSource)
        await this.connectConversation(sessionID)
        console.info('[Fieldnote prompt] Session stored for this tab', { requestID, sessionID, reused: false })
      } else {
        console.info('[Fieldnote prompt] Reusing tab session', { requestID, sessionID })
        await this.connectConversation(sessionID)
      }
      if (abort.signal.aborted) {
        console.info('[Fieldnote prompt] Prompt aborted after session creation', { requestID, sessionID })
        return
      }
      updateWorkspace({ renderNotice: 'Generating artwork…', renderFailed: false, renderProcessing: true })
      let currentState = workspaceStore.get(workspaceAtom)
      let result = await requestArtworkEdit({
        instruction,
        source: currentState.source,
        parameters: currentState.parameters,
        sourceEdited: this.sourceDirty,
        parametersEdited: this.parametersDirty,
        sessionID,
        signal: abort.signal,
      })
      if (abort.signal.aborted) {
        console.info('[Fieldnote prompt] Prompt aborted after generation', { requestID })
        return
      }
      let source = workspaceStore.get(workspaceAtom).source
      console.info('[Fieldnote prompt] Artwork updated successfully', {
        requestID,
        artwork: workspaceStore.get(workspaceAtom).name,
        sourceLength: source.length,
        url: location.href,
      })
      this.promptPreviousSource = undefined
      this.sourceDirty = false
      this.parametersDirty = false
      updateArtworkSessionSource(source)
      updateWorkspace({ renderNotice: '', renderFailed: false, renderProcessing: false })
    } catch (error) {
      if (abort.signal.aborted) {
        console.info('[Fieldnote prompt] Prompt aborted', { requestID })
        return
      }
      let message = error instanceof Error ? error.message : 'Artwork generation failed'
      console.error('[Fieldnote prompt] Prompt failed', { requestID, message, error })
      updateWorkspace({ renderNotice: message, renderFailed: true, renderProcessing: false })
    } finally {
      if (this.promptAbort === abort) {
        this.promptAbort = undefined
        updateWorkspace({ promptPending: false })
        console.info('[Fieldnote prompt] Prompt finished', { requestID })
      }
    }
  }

  cancelPrompt() {
    let state = workspaceStore.get(workspaceAtom)
    // After a reload only the event log knows a generation is running.
    if (!state.promptPending && !conversationRunning(state.conversationEvents)) return
    console.info('[Fieldnote prompt] Stop requested')
    this.generation++
    let sessionID = artworkSession(this.promptPreviousSource ?? workspaceStore.get(workspaceAtom).source)
    if (sessionID) {
      abortArtworkSession({ sessionID }).catch((error) => {
        console.error('[Fieldnote prompt] Could not stop server session', { sessionID, error })
      })
    } else {
      console.info('[Fieldnote prompt] No server session ID is available yet; only the browser request can be aborted')
    }
    this.promptAbort?.abort()
    if (this.promptPreviousSource !== undefined) {
      updateWorkspace({ source: this.promptPreviousSource, promptPending: false, renderNotice: 'Stopped.', renderFailed: false, renderProcessing: false })
      this.codeInspector?.setSource(this.promptPreviousSource)
      this.promptPreviousSource = undefined
    } else {
      updateWorkspace({ promptPending: false, renderNotice: 'Stopped.', renderFailed: false, renderProcessing: false })
    }
  }

  private commitSourceUrl(source: string, name: string) {
    let url = new URL(location.href)
    url.searchParams.set('source', encodeSource(source))
    url.searchParams.set('name', name)
    history.pushState(null, '', url)
  }

  clear() { clearArtworkSession(); location.href = blankStudyUrl(location.origin) }

  /** Submit a canned instruction through the normal prompt flow. */
  submitPrompt(text: string) {
    updateWorkspace({ promptText: text })
    return this.promptArtwork()
  }

  /**
   * External-agent takeover: the tab is controlled over MCP through a control
   * ID instead of the built-in conversation. The control channel reuses the
   * same tool protocol on its own WebSocket; edits mark the source dirty so a
   * later internal prompt re-anchors correctly.
   */
  useExternalAgent() {
    let controlID = workspaceStore.get(workspaceAtom).controlID || sessionStorage.getItem('fieldart-control-id') || `ctl_${randomUUID().replaceAll('-', '')}`
    sessionStorage.setItem('fieldart-control-id', controlID)
    this.cancelPrompt()
    updateWorkspace({ externalAgent: true, controlID })
    this.connectControl(controlID)
  }

  exitExternalAgent() {
    updateWorkspace({ externalAgent: false, controlAgentActive: false })
    this.controlSocket?.close()
    this.controlSocket = undefined
  }

  private controlSocket: WebSocket | undefined
  private controlPingTimer: ReturnType<typeof setInterval> | undefined

  private connectControl(controlID: string) {
    if (this.controlSocket) return
    let url = new URL(`/api/control/${encodeURIComponent(controlID)}/events`, artworkBackendURL)
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
    let socket = new WebSocket(url)
    this.controlSocket = socket
    socket.addEventListener('open', () => {
      clearInterval(this.controlPingTimer)
      this.controlPingTimer = setInterval(() => {
        if (socket.readyState === WebSocket.OPEN) socket.send('ping')
      }, 20_000)
    }, { once: true })
    socket.addEventListener('message', (event) => {
      if (socket !== this.controlSocket || typeof event.data !== 'string' || event.data === 'pong') return
      let value: unknown
      try {
        value = JSON.parse(event.data)
      } catch {
        return
      }
      if (!isRecord(value) || value.type !== 'fieldart.file.request' || typeof value.id !== 'string' || !isRecord(value.request)) return
      let id = value.id
      let request = value.request
      updateWorkspace({ controlAgentActive: true })
      this.artworkToolQueue.run(() => this.executeArtworkFileRequest(request)).then(
        (result) => {
          // External edits invalidate the internal model's view of the file.
          if (request.type === 'edit' || request.type === 'write') this.sourceDirty = true
          if (request.type === 'set_parameters') this.parametersDirty = true
          socket.send(JSON.stringify({ type: 'fieldart.file.response', id, ok: true, result }))
        },
        (error) => {
          socket.send(JSON.stringify({
            type: 'fieldart.file.response',
            id,
            ok: false,
            error: error instanceof Error ? error.message : 'Artwork tool failed',
            source: workspaceStore.get(workspaceAtom).source,
          }))
        },
      )
    })
    socket.addEventListener('close', () => {
      if (socket !== this.controlSocket) return
      this.controlSocket = undefined
      clearInterval(this.controlPingTimer)
      this.controlPingTimer = undefined
      // Reconnect while external mode remains active.
      let state = workspaceStore.get(workspaceAtom)
      if (state.externalAgent && state.controlID === controlID) {
        setTimeout(() => {
          let current = workspaceStore.get(workspaceAtom)
          if (current.externalAgent && current.controlID === controlID && !this.controlSocket) this.connectControl(controlID)
        }, 2000)
      }
    })
  }

  /** Reset to the blank study in place and ask the model for a fresh piece. */
  async clearAndCreate() {
    let state = workspaceStore.get(workspaceAtom)
    if (state.promptPending) return
    clearArtworkSession()
    updateWorkspace({ conversationEvents: [], conversationStatus: '' })
    await this.replaceSource(blankStudySource, 'Untitled study')
    await this.submitPrompt('Start from this blank canvas and invent a completely new generative artwork. Any subject, any technique — surprise me.')
  }

  private connectConversation(sessionID: string | undefined): Promise<void> {
    if (sessionID && this.conversationSessionID === sessionID && this.conversationSocket) {
      return this.conversationReady ?? Promise.resolve()
    }
    this.disconnectConversation()
    if (!sessionID) {
      updateWorkspace({ conversationEvents: [], conversationStatus: 'Start a prompt to create a conversation.' })
      return Promise.resolve()
    }
    this.conversationSessionID = sessionID
    updateWorkspace({ conversationEvents: [], conversationStatus: 'Connecting…' })
    let url = new URL(`/api/session/${encodeURIComponent(sessionID)}/events`, artworkBackendURL)
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
    let socket = new WebSocket(url)
    this.conversationSocket = socket
    this.conversationReady = new Promise((resolve, reject) => {
      socket.addEventListener('open', () => resolve(), { once: true })
      socket.addEventListener('error', () => reject(new Error('Could not connect to the artwork session')), { once: true })
    })
    // Keepalive: proxies drop idle WebSockets during long model turns.
    socket.addEventListener('open', () => {
      clearInterval(this.conversationPingTimer)
      this.conversationPingTimer = setInterval(() => {
        if (socket.readyState === WebSocket.OPEN) socket.send('ping')
      }, 20_000)
    }, { once: true })
    socket.addEventListener('message', (event) => {
      if (socket !== this.conversationSocket || typeof event.data !== 'string' || event.data === 'pong') return
      try {
        let value: unknown = JSON.parse(event.data)
        if (isRecord(value) && value.type === 'fieldart.file.request' && typeof value.id === 'string' && isRecord(value.request)) {
          let id = value.id
          let request = value.request
          this.artworkToolQueue.run(() => this.executeArtworkFileRequest(request)).then(
            (result) => {
              console.info('[Fieldnote tools] File operation succeeded', { id, request, result })
              socket.send(JSON.stringify({ type: 'fieldart.file.response', id, ok: true, result }))
            },
            (error) => {
              console.error('[Fieldnote tools] File operation failed', { id, request, error })
              socket.send(JSON.stringify({
                type: 'fieldart.file.response',
                id,
                ok: false,
                error: error instanceof Error ? error.message : 'Artwork tool failed',
                // Failures carry the current source so the model can recover without a read tool.
                source: workspaceStore.get(workspaceAtom).source,
              }))
            },
          )
          return
        }
        let message = parseConversationEvent(value)
        if (!message || message.properties.sessionID !== sessionID) return
        updateWorkspace((state) => ({ ...state, conversationEvents: appendConversationEvent(state.conversationEvents, message), conversationStatus: '' }))
      } catch {
        updateWorkspace({ conversationStatus: 'The conversation response was invalid.' })
      }
    })
    socket.addEventListener('close', () => {
      if (socket !== this.conversationSocket) return
      this.conversationSocket = undefined
      this.conversationReady = undefined
      clearInterval(this.conversationPingTimer)
      this.conversationPingTimer = undefined
      // Reconnect as long as this session is still the tab's session. The
      // socket carries the tool RPC, so it must stay up even when the
      // conversation panel is closed (for example during sidebar prompts).
      if (this.conversationSessionID !== sessionID) return
      updateWorkspace({ conversationStatus: 'Reconnecting…' })
      this.conversationReconnect = setTimeout(() => this.connectConversation(sessionID), 1_000)
    })
    return this.conversationReady
  }

  private async executeArtworkFileRequest(request: Record<string, unknown>) {
    let state = workspaceStore.get(workspaceAtom)
    let current = state.source
    let previousDefinitions = state.definition?.parameters ?? {}
    let operation = parseArtworkFileRequest(request)
    if (operation.type === 'screenshot') {
      let capture = await this.capturePreview()
      let encoded = await encodeArtworkScreenshot(capture)
      return { message: 'Screenshot captured', ...encoded }
    }
    if (operation.type === 'set_parameters') return this.applyModelParameters(operation.changes)
    let result = applyArtworkFileRequest(current, operation)
    if ('content' in result) return result
    let source = result.source
    let applied = await this.replaceSource(source, undefined, false, false)
    if (!applied) {
      // Validate-then-commit: the render worker kept the previous artwork
      // running, so reverting is just restoring the visible source state.
      let error = workspaceStore.get(workspaceAtom).status.replace(/^Preview failed:\s*/, '') || 'artwork.js failed validation'
      updateWorkspace({ source: current, status: 'URL source preview · Not saved', renderNotice: '', renderFailed: false, renderProcessing: false })
      this.codeInspector?.setSource(current)
      if (this.viewport) this.viewport.dataset.ready = 'true'
      throw new Error(`artwork.js failed validation: ${error}`)
    }
    await this.adoptChangedParameterDefaults(previousDefinitions)
    this.commitSourceUrl(source, workspaceStore.get(workspaceAtom).name)
    updateArtworkSessionSource(source)
    this.sourceDirty = false
    return operation.type === 'edit'
      ? { message: 'Edited artwork.js successfully', ...artworkPatch('artwork.js', current, source) }
      : { message: 'Wrote artwork.js successfully' }
  }

  /**
   * After an AI edit reloads the source, parameter values are preserved by the
   * runtime, so an edit that only changes a parameter default would be
   * invisible. Adopt the new default for every parameter whose default the
   * edit changed, while keeping values for untouched parameters.
   */
  private async adoptChangedParameterDefaults(previousDefinitions: Record<string, StudyParameterDefinition>) {
    let state = workspaceStore.get(workspaceAtom)
    let definitions = state.definition?.parameters ?? {}
    let changes: StudyParameters = {}
    for (let [key, definition] of Object.entries(definitions)) {
      let previousDefault = previousDefinitions[key]?.default
      if (definition.default === previousDefault) continue
      if (state.parameters[key] === definition.default) continue
      changes[key] = definition.default
    }
    if (Object.keys(changes).length === 0) return
    await this.setParameters({ ...state.parameters, ...changes })
  }

  private disconnectConversation() {
    clearTimeout(this.conversationReconnect)
    this.conversationReconnect = undefined
    clearInterval(this.conversationPingTimer)
    this.conversationPingTimer = undefined
    this.conversationSessionID = undefined
    let socket = this.conversationSocket
    this.conversationSocket = undefined
    this.conversationReady = undefined
    socket?.close(1000, 'Conversation closed')
  }

  async exportPng() {
    if (!workspaceStore.get(workspaceAtom).definition) return
    updateWorkspace({ exportLabel: 'Rendering…' })
    try {
      let state = workspaceStore.get(workspaceAtom)
      if (this.loadedSource !== state.source) {
        let loaded = await this.request({ type: 'load', source: state.source }, 'load')
        if (loaded.type !== 'loaded') throw new Error('Artwork could not be loaded for export')
        await this.request({ type: 'parameters', parameters: state.parameters }, 'parameters')
      }
      let result = await this.request({ type: 'export', width: 3300, height: 5100 }, 'export')
      if (result.type !== 'blob') return
      let link = document.createElement('a')
      link.href = URL.createObjectURL(result.blob)
      link.download = `fieldnote-${workspaceStore.get(workspaceAtom).definition?.id ?? 'artwork'}.png`
      link.click()
      URL.revokeObjectURL(link.href)
      updateWorkspace({ exportLabel: 'Exported' })
      setTimeout(() => updateWorkspace({ exportLabel: 'Export' }), 1400)
    } catch { updateWorkspace({ exportLabel: 'Export failed' }) }
  }

  async capturePreview(): Promise<Blob> {
    let result = await this.request({ type: 'capture' }, 'capture')
    if (result.type !== 'blob') throw new Error('Preview capture failed')
    return result.blob
  }

  private createWorker(canvas: HTMLCanvasElement) {
    this.disposeWorker(new Error('Rendering worker replaced'))
    let bounds = this.previewResolution()
    let worker = new Worker(new URL('./artwork-worker.ts', import.meta.url), { type: 'module' })
    this.worker = worker
    this.loadedSource = undefined
    worker.onmessage = (event: MessageEvent<ArtworkWorkerResponse>) => this.handleWorkerMessage(event.data)
    worker.onerror = (event) => this.failWorker(`Rendering worker crashed: ${event.message}`)
    this.workerReady = new Promise((resolve, reject) => {
      let timeout = setTimeout(() => reject(new Error('Rendering worker did not start')), renderTimeoutMs)
      let listener = (event: MessageEvent<ArtworkWorkerResponse>) => {
        if (event.data.type !== 'ready') return
        clearTimeout(timeout)
        worker.removeEventListener('message', listener)
        resolve()
      }
      worker.addEventListener('message', listener)
    })
    let offscreen = canvas.transferControlToOffscreen()
    let message: ArtworkWorkerRequest = { type: 'initialize', canvas: offscreen, width: bounds.pixelWidth, height: bounds.pixelHeight }
    worker.postMessage(message, [offscreen])
  }

  private async request(message: ArtworkWorkerCommand, kind: PendingRequest['kind']): Promise<ArtworkWorkerResponse> {
    if (!this.workerReady) await new Promise<void>((resolve) => this.workerWaiters.push(resolve))
    await this.workerReady
    if (!this.worker) throw new Error('Rendering worker is unavailable')
    let requestId = ++this.requestId
    updateWorkspace((state) => ({ ...state, debug: { ...state.debug, operation: labelFor(kind), renderActive: kind === 'parameters' ? true : state.debug.renderActive } }))
    return new Promise((resolve, reject) => {
      let slowTimer = setTimeout(() => updateWorkspace({ renderNotice: `${labelFor(kind)} is taking longer than expected.`, renderFailed: false, renderProcessing: true }), slowRenderMs)
      let warningTimer = setTimeout(() => updateWorkspace({ renderNotice: `${labelFor(kind)} is still running after ten seconds. This artwork may be too complex.`, renderFailed: false, renderProcessing: true }), renderTimeoutMs)
      this.pending.set(requestId, { kind, resolve, reject, slowTimer, warningTimer })
      this.worker!.postMessage({ ...message, requestId } as ArtworkWorkerRequest)
    })
  }

  private handleWorkerMessage(message: ArtworkWorkerResponse) {
    if (message.type === 'ready') return
    if (message.requestId === undefined) { if (message.type === 'error') this.failWorker(message.message); return }
    let pending = this.pending.get(message.requestId)
    if (!pending) return
    clearTimeout(pending.slowTimer)
    clearTimeout(pending.warningTimer)
    this.pending.delete(message.requestId)
    if (message.type === 'error') {
      pending.reject(new Error(message.message))
      updateWorkspace({ renderNotice: message.message, renderFailed: true, renderProcessing: false })
      return
    }
    if (message.type === 'loaded') this.loadedSource = workspaceStore.get(workspaceAtom).source
    if ('timing' in message) {
      updateWorkspace((state) => ({
        ...state,
        debug: {
          ...state.debug,
          operation: labelFor(pending.kind),
          evaluationMs: message.timing.evaluationMs,
          renderMs: message.timing.renderMs,
          totalMs: message.timing.evaluationMs + message.timing.renderMs,
          marks: message.timing.marks,
        },
      }))
    }
    pending.resolve(message)
  }

  private failWorker(message: string) {
    if (this.viewport) this.viewport.dataset.ready = workspaceStore.get(workspaceAtom).definition ? 'true' : 'false'
    updateWorkspace({ renderNotice: `Artwork stopped: ${message}`, renderFailed: true, renderProcessing: false })
    this.disposeWorker(new Error(message))
  }

  private disposeWorker(error: Error) {
    this.worker?.terminate()
    this.worker = undefined
    this.workerReady = undefined
    this.loadedSource = undefined
    for (let pending of this.pending.values()) {
      clearTimeout(pending.slowTimer)
      clearTimeout(pending.warningTimer)
      pending.reject(error)
    }
    this.pending.clear()
  }

  private resizePreview() {
    if (!this.viewport) return
    let resolution = this.previewResolution()
    if (!this.canvas) return
    this.canvas.style.width = `${resolution.cssWidth}px`
    this.canvas.style.height = `${resolution.cssHeight}px`
    updateWorkspace((state) => ({
      ...state,
      debug: {
        ...state.debug,
        cssWidth: resolution.cssWidth,
        cssHeight: resolution.cssHeight,
        pixelWidth: resolution.pixelWidth,
        pixelHeight: resolution.pixelHeight,
        devicePixelRatio: this.pixelRatio,
      },
    }))
    if (this.workerReady) this.request({ type: 'resize', width: resolution.pixelWidth, height: resolution.pixelHeight }, 'resize').catch(() => {})
  }

  private async drainParameterRenders() {
    this.parameterRenderActive = true
    try {
      while (this.queuedParameters) {
        let parameters = this.queuedParameters
        this.queuedParameters = undefined
        await this.request({ type: 'parameters', parameters }, 'parameters')
      }
      if (this.viewport) this.viewport.dataset.ready = 'true'
      updateWorkspace({ renderNotice: '', renderFailed: false, renderProcessing: false })
    } catch {
      /* Worker errors are surfaced by the request handler. */
    } finally {
      this.parameterRenderActive = false
      updateWorkspace((state) => ({ ...state, debug: { ...state.debug, renderActive: false, renderQueued: Boolean(this.queuedParameters) } }))
      if (this.queuedParameters) this.drainParameterRenders()
    }
  }

  private previewResolution() {
    let bounds = this.viewport?.getBoundingClientRect() ?? { width: 1, height: 1 }
    let cssHeight = Math.max(320, Math.min(bounds.height - 48, (bounds.width - 48) * (17 / 11)))
    let cssWidth = cssHeight * (11 / 17)
    if (cssWidth > bounds.width - 40) { cssWidth = bounds.width - 40; cssHeight = cssWidth * (17 / 11) }
    return resolveScreenResolution(cssWidth, cssHeight, this.pixelRatio)
  }
}

function labelFor(kind: PendingRequest['kind']) {
  if (kind === 'load') return 'Artwork evaluation'
  if (kind === 'parameters') return 'Artwork rendering'
  if (kind === 'export') return 'PNG export'
  if (kind === 'capture') return 'Preview capture'
  return 'Preview resize'
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export const workspaceController = new WorkspaceController()
