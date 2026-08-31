import { useAtomValue } from 'jotai'
import { PatchDiff } from '@pierre/diffs/react'
import { memo, useRef, useState } from 'react'
import { Streamdown } from 'streamdown'

import type { NumberParameterDefinition, StudyParameterDefinition, StudyParameters } from './study-definition.ts'
import { workspaceController } from './workspace-controller.ts'
import { updateWorkspace, workspaceAtom } from './workspace-state.ts'
import { color, isInSrgbGamut, oklch, parseColor, toOklch } from './generative/color.ts'
import { conversationFromEvents, conversationRunning, reasoningSummary, type ConversationMessage, type ConversationPart, type ConversationEvent } from './assets/conversation-events.ts'
import { conversationDisplayItems, type ConversationActivityPart } from './assets/conversation-display.ts'
import { OklchColorPicker } from './assets/color-picker/OklchColorPicker.tsx'
import './styles.css'

export function FieldnoteApp() {
  let state = useAtomValue(workspaceAtom)
  let definitions = state.definition?.parameters ?? {}
  let groups = parameterGroups(definitions)
  // The seed is controlled by Reseed, not the rail; without other parameters there is nothing to show.
  let hasParameters = groups.some(([, entries]) => entries.some(([key]) => key !== 'seed'))
  return (
    <main className="workspace">
      <section aria-label="Artwork preview" className="stage" ref={workspaceController.setViewport}>
        <div className={`artwork-frame ${state.renderProcessing ? 'processing' : ''}`}>
          {state.renderNotice && <div className={`render-notice ${state.renderFailed ? 'failed' : ''}`} role={state.renderFailed ? 'alert' : 'status'} aria-live="polite"><span className="render-notice-dot" />{state.renderNotice}</div>}
          <canvas key={state.canvasGeneration} aria-label={`Generated ${state.name || 'artwork'} artwork`} ref={workspaceController.setCanvas} />
        </div>
      </section>

      <nav aria-label="Study actions" className="panel verb-panel">
        <button onClick={() => workspaceController.newSeed()}>Reseed</button>
        <button onClick={() => workspaceController.toggleCode()}>Code</button>
        <button onClick={() => workspaceController.clear()}>Clear</button>
        <button className="primary" onClick={() => workspaceController.exportPng()}>Export</button>
      </nav>

      {hasParameters && !state.externalAgent && <aside aria-label="Study controls" className="panel rail">
        <div className="rail-head">
          <b>Parameters</b>
          <button onClick={() => workspaceController.setParameters({ ...(state.definition ? defaults(state.definition.parameters) : {}) })}>Reset</button>
        </div>
        <div className="rail-cells">
          {groups.map(([group, entries]) => <ControlGroup key={group} title={group}>
            {entries.filter(([key]) => key !== 'seed').map(([key, definition]) => <ParameterControl key={key} parameterKey={key} definition={definition} value={state.parameters[key]} />)}
          </ControlGroup>)}
        </div>
      </aside>}

      {state.externalAgent
        ? <ExternalAgentPanel controlID={state.controlID} agentActive={state.controlAgentActive} />
        : <ConversationPanel events={state.conversationEvents} status={state.conversationStatus} resetting={state.conversationResetting} promptText={state.promptText} promptPending={state.promptPending} promptReady={Boolean(state.definition)} />}

      {state.showCode && <CodePanel codeStatus={state.codeStatus} />}

      <div className="whisper">
        <button onClick={() => workspaceController.toggleDebug()}>debug</button>
      </div>
      {state.showDebug && <DebugPanel />}
    </main>
  )
}

function ConversationPanel({ events, status, resetting, promptText, promptPending, promptReady }: { events: ConversationEvent[]; status: string; resetting: boolean; promptText: string; promptPending: boolean; promptReady: boolean }) {
  let messages = conversationFromEvents(events)
  let items = conversationDisplayItems(messages)
  let usage = import.meta.env.DEV ? sessionUsage(events) : undefined
  let blank = items.length === 0 && !status
  // The event log keeps the running state true across page reloads, so an
  // in-flight generation can still be stopped after a refresh.
  let pending = promptPending || conversationRunning(events)
  return <div className="thread-stack">
  <section aria-label="Conversation" className="panel thread">
    <header><strong>Conversation</strong>{usage && usage.totalTokens > 0 && <span className="conversation-usage" title={`${usage.promptTokens.toLocaleString()} in (${usage.cachedTokens.toLocaleString()} cached) · ${usage.completionTokens.toLocaleString()} out`}>{formatTokens(usage.totalTokens)} · ~${usage.cost.toFixed(4)}</span>}{!blank && <div className="conversation-actions"><button aria-label="Export session" onClick={() => workspaceController.exportSession()}>Export</button><button disabled={resetting} onClick={() => workspaceController.resetConversation()}>Reset</button></div>}</header>
    {!blank && <div className="conversation-list" ref={workspaceController.setConversationList}>
      <div className="conversation-content" ref={workspaceController.setConversationContent}>
        {status && <p className="conversation-status">{status}</p>}
        {items.map((item) => item.type === 'user'
          ? <UserMessage key={item.id} message={item.message} />
          : item.type === 'text'
            ? <AssistantText key={item.id} part={item.part} />
            : <ActivityGroup key={item.id} entries={item.entries} />)}
      </div>
    </div>}
    <div className="conversation-prompt">
      <ArtworkPrompt id="artwork-prompt" text={promptText} pending={pending} ready={promptReady} />
    </div>
  </section>
  <div className="thread-suggestions">
    <button disabled={pending || !promptReady} onClick={() => workspaceController.clearAndCreate()}>Make something new</button>
    <button onClick={() => workspaceController.useExternalAgent()}>Use external agent</button>
  </div>
  </div>
}

function ExternalAgentPanel({ controlID, agentActive }: { controlID: string; agentActive: boolean }) {
  let mcpUrl = `${location.origin}/mcp`
  let configSnippet = `"mcp": {\n  "fieldart": { "type": "remote", "url": "${mcpUrl}" }\n}`
  let kickoffPrompt = `Edit the FieldArt artwork with control ID ${controlID} using the fieldart MCP tools. Call fieldart_api_reference first to learn the language, then fieldart_read to see the current source. Build something you think is beautiful, and define parameters for the different aspects of the artwork`
  return <div className="thread-stack">
    <section aria-label="External agent" className="panel thread external-agent">
      <header><strong>External agent</strong><div className="conversation-actions"><button onClick={() => workspaceController.exitExternalAgent()}>Back to conversation</button></div></header>
      <div className="external-agent-body">
        <p className="external-agent-step">1 · Add the FieldArt MCP server to your agent (OpenCode, Claude Code, anything MCP):</p>
        <CopyBlock text={configSnippet} />
        <p className="external-agent-step">2 · Paste this prompt into your agent to hand it the artwork:</p>
        <CopyBlock text={kickoffPrompt} />
        <p className={`external-agent-status ${agentActive ? 'active' : ''}`}>{agentActive ? 'Agent connected' : 'Waiting for an agent…'}</p>
      </div>
    </section>
  </div>
}

function CopyBlock({ text }: { text: string }) {
  let [copied, setCopied] = useState(false)
  return <div className="copy-block">
    <pre><code>{text}</code></pre>
    <button onClick={() => { navigator.clipboard.writeText(text).catch(() => {}); setCopied(true); setTimeout(() => setCopied(false), 1500) }}>{copied ? 'Copied' : 'Copy'}</button>
  </div>
}

const UserMessage = memo(function UserMessage({ message }: { message: ConversationMessage }) {
  return <article className="conversation-message user">
    {message.content.map((part) => <ConversationPartView key={part.id} part={part} />)}
  </article>
})

const AssistantText = memo(function AssistantText({ part }: { part: Extract<ConversationPart, { type: 'text' }> }) {
  return <article className="conversation-message assistant conversation-message-text">
    <ConversationPartView part={part} />
  </article>
})

const ActivityGroup = memo(function ActivityGroup({ entries }: { entries: Array<{ id: string; part: ConversationActivityPart }> }) {
  let [expanded, setExpanded] = useState(false)
  let hidden = entries.slice(0, -5)
  let visible = entries.slice(-5)
  return <section className="conversation-activity-group" aria-label="Thoughts and tool calls">
    {hidden.length > 0 && !expanded && <button className="conversation-activity-more" onClick={() => setExpanded(true)}><span className="conversation-activity-icon" aria-hidden="true">+</span><span className="conversation-activity-label">{hidden.length} more thoughts and tool calls</span></button>}
    {expanded && hidden.map((entry) => <ActivityItem key={entry.id} part={entry.part} />)}
    {visible.map((entry) => <ActivityItem key={entry.id} part={entry.part} />)}
  </section>
})

function ActivityItem({ part }: { part: ConversationActivityPart }) {
  return <div className={`conversation-activity-item conversation-activity-${part.type}`}>
    <ConversationPartView part={part} />
  </div>
}

function ConversationPartView({ part }: { part: ConversationPart }) {
  if (part.type === 'tool') return <ToolPart part={part} />
  if (part.type === 'reasoning') return <ReasoningPart part={part} />
  if (!part.text) return part.streaming ? <span className={`conversation-${part.type}-pending`} aria-label={`${part.type} in progress`} /> : null
  return <div className={`conversation-part conversation-${part.type}`}>
    <Markdown text={part.text} streaming={part.streaming} />
  </div>
}

function ReasoningPart({ part }: { part: Extract<ConversationPart, { type: 'reasoning' }> }) {
  let summary = reasoningSummary(part.text)
  return <details className="conversation-disclosure conversation-reasoning-details">
    <summary><span>{part.streaming ? 'thinking…' : summary.title ?? 'thought'}</span></summary>
    <div className="conversation-reasoning-content">
      {summary.body ? <Markdown text={summary.body} streaming={part.streaming} /> : <span className="conversation-reasoning-pending" aria-label="Reasoning in progress" />}
    </div>
  </details>
}

function ToolPart({ part }: { part: Extract<ConversationPart, { type: 'tool' }> }) {
  return <details className={`conversation-disclosure conversation-tool conversation-tool-details ${part.status}`}>
    <summary><span>{part.name}</span></summary>
    {part.text && <div className="conversation-tool-output">
      {part.name === 'read' && part.status === 'completed'
        ? <pre className="conversation-read-output"><code>{part.text}</code></pre>
        : part.name === 'edit' && part.edit
          ? <><EditToolDiff edit={part.edit} />{part.status === 'error' && <p className="conversation-tool-error">{part.text}</p>}</>
          : part.status === 'error'
            ? <p className="conversation-tool-error">{part.text}</p>
          : <Markdown text={part.text} streaming={part.status === 'running'} />}
      {part.status === 'completed' && part.validationError && <p className="conversation-tool-warning">Validation failed: {part.validationError}</p>}
    </div>}
  </details>
}

function EditToolDiff({ edit }: { edit: { path: string; patch: string; additions?: number; deletions?: number } }) {
  return <div className="conversation-edit-diff">
    <PatchDiff
      patch={edit.patch}
      options={{
        diffStyle: 'unified', diffIndicators: 'bars', disableFileHeader: true, overflow: 'wrap', themeType: 'light',
        disableBackground: false, lineDiffType: 'word-alt', hunkSeparators: 'simple', collapsedContextThreshold: 0,
        parseDiffOptions: { context: 0 },
      }}
      disableWorkerPool
    />
  </div>
}

const Markdown = memo(function Markdown({ text, streaming }: { text: string; streaming: boolean }) {
  return <Streamdown className="conversation-markdown" controls={false} mode={streaming ? 'streaming' : 'static'}>{text}</Streamdown>
})

function ArtworkPrompt({ id, text, pending, ready }: { id: string; text: string; pending: boolean; ready: boolean }) {
  let disabled = pending || !ready
  return <form className={`artwork-prompt ${disabled ? 'disabled' : ''} ${pending ? 'processing' : ''}`} onSubmit={(event) => { event.preventDefault(); workspaceController.promptArtwork() }}>
    <label className="sr-only" htmlFor={id}>Describe how to change the artwork</label>
    <textarea
      id={id}
      rows={1}
      value={text}
      disabled={disabled}
      placeholder="more ink, less fog, a slower curve…"
      onChange={(event) => updateWorkspace({ promptText: event.currentTarget.value })}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && !event.shiftKey) {
          event.preventDefault()
          event.currentTarget.form?.requestSubmit()
        }
      }}
    />
    <div className="artwork-prompt-footer">
      {pending
        ? <button type="button" className="stop" aria-label="Stop prompting" onClick={(event) => { event.preventDefault(); workspaceController.cancelPrompt() }}>
            <svg aria-hidden="true" viewBox="0 0 16 16"><rect x="5" y="5" width="6" height="6" rx="0.75" /></svg>
          </button>
        : <button type="submit" aria-label="Apply prompt" disabled={!ready || !text.trim()}>
            <svg aria-hidden="true" viewBox="0 0 16 16"><path d="M3 8h9M8.5 4.5 12 8l-3.5 3.5" /></svg>
          </button>}
    </div>
  </form>
}

function DebugPanel() {
  let { debug } = useAtomValue(workspaceAtom)
  let rows = [
    ['Operation', debug.operation],
    ['Evaluation', milliseconds(debug.evaluationMs)],
    ['WebGL render', milliseconds(debug.renderMs)],
    ['Total measured', milliseconds(debug.totalMs)],
    ['Marks', debug.marks.toLocaleString()],
    ['CSS frame', `${Math.round(debug.cssWidth)} × ${Math.round(debug.cssHeight)}`],
    ['Backing pixels', `${debug.pixelWidth} × ${debug.pixelHeight}`],
    ['Device pixel ratio', formatMetric(debug.devicePixelRatio)],
    ['Render active', debug.renderActive ? 'yes' : 'no'],
    ['Latest queued', debug.renderQueued ? 'yes' : 'no'],
  ]
  return <aside aria-label="Render debug" className="debug-panel">
    <header><strong>Render debug</strong><button onClick={() => workspaceController.toggleDebug()}>Close</button></header>
    <dl>{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
  </aside>
}

function milliseconds(value: number) { return `${formatMetric(value)} ms` }
function formatMetric(value: number) { return value < 10 ? value.toFixed(2) : value.toFixed(1) }

function CodePanel({ codeStatus }: { codeStatus: string }) {
  return <section aria-label="Study source code" className="code-panel">
    <header><div><strong>Code</strong></div><div className="code-actions">
      <button onClick={() => workspaceController.runDraft()}>Run</button>
      <button onClick={() => workspaceController.formatSource()}>Format</button>
      <button onClick={() => workspaceController.toggleCode()}>Close</button>
    </div></header>
    <div aria-label="CodeMirror source inspector" className="code-mirror-host" ref={codeMirrorHostRef} />
    {codeStatus && <p className="code-status" aria-live="polite">{codeStatus}</p>}
  </section>
}

function codeMirrorHostRef(node: HTMLDivElement | null) {
  if (node) workspaceController.mountCodeMirror(node)
  else workspaceController.unmountCodeMirror()
}

function ControlGroup({ title, children }: React.PropsWithChildren<{ title: string }>) {
  return <fieldset><legend className="sr-only">{title}</legend><div className="control-group">{children}</div></fieldset>
}

function ParameterControl({ parameterKey, definition, value }: { parameterKey: string; definition: StudyParameterDefinition; value: string | number | boolean }) {
  if (definition.type === 'number' || definition.type === 'integer') return <NumericParameterControl parameterKey={parameterKey} definition={definition} value={Number(value)} />
  if (definition.type === 'boolean') return <label className="boolean-control"><span>{definition.label}</span><input type="checkbox" aria-label={`${definition.label} parameter`} checked={Boolean(value)} onChange={(event) => workspaceController.setParameter(parameterKey, event.currentTarget.checked)} /></label>
  if (definition.type === 'color') return <OklchColorControl parameterKey={parameterKey} label={definition.label} value={String(value)} />
  return <label className="text-control"><span>{definition.label}</span><input type="text" value={String(value)} onChange={(event) => workspaceController.setParameter(parameterKey, event.currentTarget.value)} /></label>
}

function NumericParameterControl({ parameterKey, definition, value }: { parameterKey: string; definition: Extract<StudyParameterDefinition, { type: 'number' | 'integer' }>; value: number }) {
  let [editing, setEditing] = useState(false)
  let [draft, setDraft] = useState('')
  let cancelEdit = useRef(false)
  let span = definition.maximum - definition.minimum
  let progress = span === 0 ? 0 : clamp((value - definition.minimum) / span, 0, 1) * 100
  let formatted = formatNumber(value, definition.step)
  let commit = (raw: string) => {
    setEditing(false)
    if (cancelEdit.current) {
      cancelEdit.current = false
      return
    }
    let parsed = Number(raw)
    if (!Number.isFinite(parsed)) return
    let next = clamp(parsed, definition.minimum, definition.maximum)
    workspaceController.setParameter(parameterKey, definition.type === 'integer' ? Math.round(next) : next)
  }
  return <div className="range-control">
    <span title={definition.label}>{definition.label}</span>
    <input style={{ '--range-progress': `${progress}%` } as React.CSSProperties} type="range" aria-label={`${definition.label} parameter`} min={definition.minimum} max={definition.maximum} step={definition.step} value={value} onChange={(event) => workspaceController.setParameter(parameterKey, event.currentTarget.valueAsNumber)} />
    <input
      className="range-value-input"
      type="number"
      aria-label={`Edit ${definition.label} value`}
      value={editing ? draft : formatted}
      step={definition.step}
      onFocus={(event) => {
        setDraft(String(value))
        setEditing(true)
        event.currentTarget.select()
      }}
      onChange={(event) => setDraft(event.currentTarget.value)}
      onBlur={(event) => commit(event.currentTarget.value)}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur()
        if (event.key === 'Escape') {
          cancelEdit.current = true
          event.currentTarget.blur()
        }
      }}
    />
  </div>
}

function OklchColorControl({ parameterKey, label, value }: { parameterKey: string; label: string; value: string }) {
  return <div className="color-control color-space-control">
    <span>{label}</span>
    <OklchPicker label={label} value={value} onChange={(next) => workspaceController.setParameter(parameterKey, next)} />
  </div>
}

function OklchPicker({ label, value, onChange }: { label: string; value: string; onChange(value: string): void }) {
  let resolved = safeOklch(value)
  let [inputMode, setInputMode] = useState<'hex' | 'lch'>('lch')
  let [modifier, setModifier] = useState<'shift' | undefined>(undefined)
  // Alpha is preserved across edits; the picker itself works in opaque OKLCH.
  let apply = (next: { l: number; c: number; h: number }) => onChange(formatOklch({ ...next, alpha: resolved.alpha }))
  return <ColorPopover label={`Open ${label} color picker`} swatch={cssRgb(value)}>
    <OklchColorPicker
      value={{ l: resolved.l, c: resolved.c, h: resolved.h }}
      inputMode={inputMode}
      chartMode="okhsv"
      modifier={modifier}
      onChange={apply}
      onPreviewChange={apply}
      onInputModeChange={setInputMode}
      onChartModeChange={() => {}}
      onModifierChange={setModifier}
      onPointSelect={() => {}}
      onPointHover={() => {}}
      onProjectionChange={() => {}}
      onProjectionEnd={() => {}}
    />
  </ColorPopover>
}

function ColorPopover({ label, swatch, className = '', children }: React.PropsWithChildren<{ label: string; swatch: string; className?: string }>) {
  let trigger = useRef<HTMLButtonElement | undefined>(undefined)
  let panel = useRef<HTMLDivElement | undefined>(undefined)
  let listeners = useRef<AbortController | undefined>(undefined)
  let position = () => {
    if (!trigger.current || !panel.current?.matches(':popover-open')) return
    let anchor = trigger.current.getBoundingClientRect()
    let popup = panel.current.getBoundingClientRect()
    let gap = 6
    let margin = 8
    let left = Math.min(innerWidth - popup.width - margin, Math.max(margin, anchor.right - popup.width))
    let below = anchor.bottom + gap
    let top = below + popup.height <= innerHeight - margin ? below : Math.max(margin, anchor.top - popup.height - gap)
    panel.current.style.left = `${left}px`
    panel.current.style.top = `${top}px`
  }
  let setPanel = (node: HTMLDivElement | null) => {
    listeners.current?.abort()
    panel.current = node ?? undefined
    if (!node) return
    let onToggle = () => {
      listeners.current?.abort()
      listeners.current = undefined
      if (!node.matches(':popover-open')) return
      position()
      let abort = new AbortController()
      listeners.current = abort
      addEventListener('resize', position, { signal: abort.signal })
      addEventListener('scroll', position, { capture: true, passive: true, signal: abort.signal })
    }
    node.addEventListener('toggle', onToggle)
  }
  return <div className="color-picker">
    <button ref={(node) => { trigger.current = node ?? undefined }} type="button" className="color-picker-trigger" aria-label={label} onClick={() => {
      if (!panel.current) return
      if (panel.current.matches(':popover-open')) panel.current.hidePopover()
      else panel.current.showPopover()
    }}><span className="color-swatch" style={{ background: swatch }} /></button>
    <div ref={setPanel} popover="auto" className={`color-picker-popover ${className}`}>{children}</div>
  </div>
}

/** Sums conversation.usage events; totals survive reloads via event replay. Dev-only display. */
function sessionUsage(events: ConversationEvent[]) {
  let totals = { promptTokens: 0, completionTokens: 0, cachedTokens: 0, totalTokens: 0, cost: 0 }
  for (let event of events) {
    if (event.type !== 'conversation.usage') continue
    let p = event.properties
    totals.promptTokens += typeof p.promptTokens === 'number' ? p.promptTokens : 0
    totals.completionTokens += typeof p.completionTokens === 'number' ? p.completionTokens : 0
    totals.cachedTokens += typeof p.cachedTokens === 'number' ? p.cachedTokens : 0
    totals.cost += typeof p.cost === 'number' ? p.cost : 0
  }
  totals.totalTokens = totals.promptTokens + totals.completionTokens
  return totals
}

function formatTokens(count: number) {
  return count >= 1000 ? `${(count / 1000).toFixed(1)}k tok` : `${count} tok`
}

function parameterGroups(definitions: Record<string, StudyParameterDefinition>): Array<[string, Array<[string, StudyParameterDefinition]>]> {
  let groups = new Map<string, Array<[string, StudyParameterDefinition]>>()
  for (let entry of Object.entries(definitions)) { if (!groups.has(entry[1].group)) groups.set(entry[1].group, []); groups.get(entry[1].group)!.push(entry) }
  return [...groups]
}

function defaults(definitions: Record<string, StudyParameterDefinition>): StudyParameters {
  return Object.fromEntries(Object.entries(definitions).map(([key, definition]) => [key, definition.default]))
}

function formatNumber(value: number, step: number) {
  if (step >= 1) return String(Math.round(value))
  return value.toFixed(Math.min(5, Math.max(2, Math.ceil(-Math.log10(step))))).replace(/0+$/, '').replace(/\.$/, '')
}

function cssRgb(value: string) {
  try {
    let resolved = color(value)
    return `rgb(${resolved.r * 100}% ${resolved.g * 100}% ${resolved.b * 100}% / ${resolved.a})`
  } catch { return 'transparent' }
}

function safeOklch(value: string) {
  try {
    let parsed = parseColor(value)
    return 'space' in parsed && parsed.space === 'oklch' ? parsed : toOklch(parsed)
  } catch { return oklch(0.5, 0, 0, 1) }
}

function formatOklch(value: { l: number; c: number; h: number; alpha?: number }) {
  let alpha = value.alpha ?? 1
  return `oklch(${(value.l * 100).toFixed(1)}% ${value.c.toFixed(3)} ${normalizeHue(value.h).toFixed(1)}${alpha < 1 ? ` / ${(alpha * 100).toFixed(0)}%` : ''})`
}

function normalizeHue(value: number) { return ((value % 360) + 360) % 360 }
function clamp(value: number, minimum: number, maximum: number) { return Math.max(minimum, Math.min(maximum, value)) }
