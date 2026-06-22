import { useAtomValue } from 'jotai'
import { MultiFileDiff } from '@pierre/diffs/react'
import { memo } from 'react'

import type { NumberParameterDefinition, StudyParameterDefinition, StudyParameters } from './study-definition.ts'
import { workspaceController } from './workspace-controller.ts'
import { updateWorkspace, workspaceAtom, type PromptChangeLogEntry } from './workspace-state.ts'
import { color, isInSrgbGamut, oklch, parseColor, toOklch } from './generative/color.ts'
import { conversationFromEvents, type OpenCodeEvent } from './assets/opencode-events.ts'
import './styles.css'

export function FieldnoteApp() {
  let state = useAtomValue(workspaceAtom)
  let definitions = state.definition?.parameters ?? {}
  let groups = parameterGroups(definitions)
  return (
    <main className="workspace">
      <div className={`body-grid ${state.showCode || state.showLog ? 'with-left-panel' : ''} ${state.showConversation ? 'with-conversation' : ''}`}>
        {state.showCode && <CodePanel codeStatus={state.codeStatus} />}
        {state.showLog && <LogPanel entries={state.promptLog} themeMode={state.themeMode} />}
        <section aria-label="Artwork preview" className="artwork-preview" ref={workspaceController.setViewport}>
          <div className={`artwork-frame ${state.renderProcessing ? 'processing' : ''}`}>
            {state.renderNotice && <div className={`render-notice ${state.renderFailed ? 'failed' : ''}`} role={state.renderFailed ? 'alert' : 'status'} aria-live="polite"><span className="render-notice-dot" />{state.renderNotice}</div>}
            <canvas key={state.canvasGeneration} aria-label={`Generated ${state.name || 'artwork'} artwork`} ref={workspaceController.setCanvas} />
          </div>
        </section>
        <aside aria-label="Study controls" className="controls">
          <div className="study-intro">
            <StudyIdentity name={state.name || state.definition?.id || 'Loading study'} editing={state.editingName} draft={state.draftName} />
            <p>URL source preview. Every seed is repeatable.</p>
            <div className="study-actions">
              <button onClick={() => workspaceController.toggleDebug()}>Debug</button>
              <button onClick={() => workspaceController.toggleCode()}>Code</button>
              <button onClick={() => workspaceController.toggleLog()}>Log</button>
              <button onClick={() => workspaceController.toggleConversation()}>Conversation</button>
            </div>
          </div>
          <ArtworkPrompt text={state.promptText} pending={state.promptPending} ready={Boolean(state.definition)} />
          {groups.map(([group, entries]) => <ControlGroup key={group} title={group}>
            {entries.filter(([key]) => key !== 'seed').map(([key, definition]) => <ParameterControl key={key} parameterKey={key} definition={definition} value={state.parameters[key]} />)}
          </ControlGroup>)}
          <ControlGroup title="Variation"><button onClick={() => workspaceController.newSeed()}>New seed</button></ControlGroup>
          <div className="bottom-actions">
            <button onClick={() => workspaceController.setParameters({ ...(state.definition ? defaults(state.definition.parameters) : {}) })}>Reset</button>
            <button className="primary" onClick={() => workspaceController.exportPng()}>Export</button>
          </div>
          <p className="export-detail">3300 × 5100 px · sRGB PNG</p>
        </aside>
        {state.showConversation && <ConversationPanel events={state.conversationEvents} status={state.conversationStatus} />}
      </div>
      {state.showDebug && <DebugPanel />}
    </main>
  )
}

function ConversationPanel({ events, status }: { events: OpenCodeEvent[]; status: string }) {
  let messages = conversationFromEvents(events)
  let items = messages.flatMap(conversationItems)
  return <section aria-label="OpenCode conversation" className="conversation-panel">
    <header><strong>Conversation</strong><button onClick={() => workspaceController.toggleConversation()}>Close</button></header>
    <div className="conversation-list">
      {status && <p className="conversation-status">{status}</p>}
      {items.map((item) => <ConversationMessage key={item.key} side={item.side} label={item.label} text={item.text} />)}
    </div>
  </section>
}

const ConversationMessage = memo(function ConversationMessage({ side, label, text }: { side: string; label: string; text: string }) {
  return <article className={`conversation-message ${side}`}>
    {label && <span>{label}</span>}
    <pre>{text}</pre>
  </article>
})

function conversationItems(message: unknown, messageIndex: number) {
  let record = isRecord(message) ? message : {}
  let type = typeof record.type === 'string' ? record.type : 'message'
  let side = type === 'user' ? 'user' : 'assistant'
  let id = typeof record.id === 'string' ? record.id : `message-${messageIndex}`
  if (type === 'assistant' && Array.isArray(record.content)) {
    return record.content.map((part, partIndex) => {
      let partRecord = isRecord(part) ? part : {}
      let partID = typeof partRecord.id === 'string' ? partRecord.id : `part-${partIndex}`
      return {
        key: `${id}:${partID}`,
        side,
        label: typeof partRecord.type === 'string' && partRecord.type !== 'text' ? partRecord.type : '',
        text: conversationText(part),
      }
    })
  }
  return [{ key: id, side, label: type === 'user' || type === 'assistant' ? '' : type, text: conversationText(record.text ?? record.content ?? message) }]
}

function conversationText(value: unknown): string {
  if (typeof value === 'string') return value
  if (isRecord(value) && typeof value.text === 'string') return value.text
  try { return JSON.stringify(value, null, 2) ?? String(value) } catch { return String(value) }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function ArtworkPrompt({ text, pending, ready }: { text: string; pending: boolean; ready: boolean }) {
  return <form className={`artwork-prompt ${pending ? 'processing' : ''}`} onSubmit={(event) => { event.preventDefault(); workspaceController.promptArtwork() }}>
    <label className="sr-only" htmlFor="artwork-prompt">Describe how to change the artwork</label>
    <textarea
      id="artwork-prompt"
      rows={1}
      value={text}
      disabled={pending || !ready}
      placeholder="Describe how you want to change the artwork…"
      onChange={(event) => updateWorkspace({ promptText: event.currentTarget.value })}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && event.shiftKey) {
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

function StudyIdentity({ name, editing, draft }: { name: string; editing: boolean; draft: string }) {
  if (!editing) return <button aria-label="Study identity" className="identity-display" onClick={() => updateWorkspace({ editingName: true, draftName: name })}><h1>{name}</h1></button>
  return <div className="identity-editor">
    <input aria-label="Study name" value={draft} autoFocus onChange={(event) => updateWorkspace({ draftName: event.currentTarget.value })} onKeyDown={(event) => {
      if (event.key === 'Enter') workspaceController.saveName(event.currentTarget.value)
      if (event.key === 'Escape') updateWorkspace({ editingName: false })
    }} />
    <button onClick={() => workspaceController.saveName(draft)}>Save</button>
  </div>
}

function CodePanel({ codeStatus }: { codeStatus: string }) {
  return <section aria-label="Study source code" className="code-panel">
    <header><div><strong>Source</strong></div><div className="code-actions">
      <button onClick={() => workspaceController.runDraft()}>Run</button>
      <button onClick={() => workspaceController.formatSource()}>Format</button>
      <button onClick={() => workspaceController.toggleCode()}>Close</button>
    </div></header>
    <div aria-label="CodeMirror source inspector" className="code-mirror-host" ref={codeMirrorHostRef} />
    {codeStatus && <p className="code-status" aria-live="polite">{codeStatus}</p>}
  </section>
}

function LogPanel({ entries, themeMode }: { entries: PromptChangeLogEntry[]; themeMode: 'light' | 'dark' }) {
  return <section aria-label="Artwork change log" className="log-panel">
    <header><strong>Log</strong><button onClick={() => workspaceController.toggleLog()}>Close</button></header>
    <div className="log-list">
      {entries.length === 0 && <p className="log-empty">Prompted artwork changes will appear here.</p>}
      {entries.map((entry) => <article className="log-entry" key={entry.id}>
        <header>
          <strong>{entry.instruction}</strong>
          <time dateTime={new Date(entry.createdAt).toISOString()}>{new Date(entry.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time>
        </header>
        {entry.parameters.length > 0 && <dl className="log-parameters">
          {entry.parameters.map((parameter) => <div key={parameter.name}>
            <dt>{parameter.name}</dt>
            <dd><code>{formatLogValue(parameter.before)}</code><span aria-hidden="true">→</span><code>{formatLogValue(parameter.after)}</code></dd>
          </div>)}
        </dl>}
        {entry.source && <div className="log-diff">
          <MultiFileDiff
            oldFile={{ name: 'artwork.js', contents: entry.source.before, cacheKey: `${entry.id}-before` }}
            newFile={{ name: 'artwork.js', contents: entry.source.after, cacheKey: `${entry.id}-after` }}
            options={{
              diffStyle: 'unified',
              diffIndicators: 'bars',
              disableFileHeader: true,
              overflow: 'wrap',
              themeType: themeMode,
              disableBackground: false,
              lineDiffType: 'word-alt',
              hunkSeparators: 'simple',
              collapsedContextThreshold: 0,
              parseDiffOptions: { context: 0 },
            }}
            disableWorkerPool
          />
        </div>}
      </article>)}
    </div>
  </section>
}

function formatLogValue(value: string | number | boolean | undefined) {
  return value === undefined ? 'unset' : typeof value === 'string' ? JSON.stringify(value) : String(value)
}

function codeMirrorHostRef(node: HTMLDivElement | null) {
  if (node) workspaceController.mountCodeMirror(node)
  else workspaceController.unmountCodeMirror()
}

function ControlGroup({ title, children }: React.PropsWithChildren<{ title: string }>) {
  return <fieldset><legend className="eyebrow">{title}</legend><div className="control-group">{children}</div></fieldset>
}

function ParameterControl({ parameterKey, definition, value }: { parameterKey: string; definition: StudyParameterDefinition; value: string | number | boolean }) {
  if (definition.type === 'number' || definition.type === 'integer') return <label className="range-control"><span>{definition.label}</span><output>{formatNumber(Number(value), definition.step)}</output><input type="range" aria-label={`${definition.label} parameter`} min={definition.minimum} max={definition.maximum} step={definition.step} value={Number(value)} onChange={(event) => workspaceController.setParameter(parameterKey, event.currentTarget.valueAsNumber)} /></label>
  if (definition.type === 'boolean') return <label className="boolean-control"><span>{definition.label}</span><input type="checkbox" aria-label={`${definition.label} parameter`} checked={Boolean(value)} onChange={(event) => workspaceController.setParameter(parameterKey, event.currentTarget.checked)} /></label>
  if (definition.type === 'color') return <OklchColorControl parameterKey={parameterKey} label={definition.label} value={String(value)} />
  return <label className="text-control"><span>{definition.label}</span><input type="text" value={String(value)} onChange={(event) => workspaceController.setParameter(parameterKey, event.currentTarget.value)} /></label>
}

function OklchColorControl({ parameterKey, label, value }: { parameterKey: string; label: string; value: string }) {
  let resolved = safeOklch(value)
  let alpha = resolved.alpha ?? 1
  let update = (next: { l?: number; c?: number; h?: number; alpha?: number }) => {
    let current = safeOklch(String(workspaceController.getParameter(parameterKey) ?? value))
    workspaceController.setParameter(parameterKey, formatOklch({ ...current, ...next }))
  }
  let updatePlane = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.type === 'pointermove' && event.buttons === 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    let bounds = event.currentTarget.getBoundingClientRect()
    update({
      c: clamp((event.clientX - bounds.left) / bounds.width, 0, 1) * 0.3,
      l: 1 - clamp((event.clientY - bounds.top) / bounds.height, 0, 1),
    })
  }
  let gamut = isInSrgbGamut(oklch(resolved.l, resolved.c, resolved.h, alpha))
  let gamutPath = oklchGamutPath(resolved.h)
  return <div className="color-control color-space-control">
    <span>{label}</span>
    <details className="color-picker">
      <summary aria-label={`Open ${label} color picker`}><span className="color-swatch" style={{ background: cssRgb(value) }} /></summary>
      <div className="color-picker-popover">
        <div className="color-picker-head"><strong>OKLCH</strong><span className={gamut ? 'gamut-ok' : 'gamut-mapped'}>{gamut ? 'sRGB' : 'Mapped to sRGB'}</span></div>
        <div
          aria-label={`${label} lightness and chroma`}
          className="oklch-plane"
          style={{ '--picker-hue': resolved.h } as React.CSSProperties}
          onPointerDown={updatePlane}
          onPointerMove={updatePlane}
        >
          <svg aria-hidden="true" className="oklch-gamut-map" viewBox="0 0 100 100" preserveAspectRatio="none">
            <defs><pattern id={`gamut-hatch-${parameterKey}`} width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="4" /></pattern></defs>
            <path className="oklch-out-of-gamut" d={`${gamutPath} L 100 100 L 100 0 Z`} fill={`url(#gamut-hatch-${parameterKey})`} />
            <path className="oklch-gamut-edge" d={gamutPath} />
          </svg>
          <span className="oklch-plane-cursor" style={{ left: `${Math.min(100, resolved.c / 0.3 * 100)}%`, top: `${(1 - resolved.l) * 100}%`, background: cssRgb(value) }} />
        </div>
        <PickerRange label="Hue" short="H" value={resolved.h} minimum={0} maximum={360} step={1} className="hue-range" onChange={(h) => update({ h })} />
        <PickerRange label="Alpha" short="A" value={alpha * 100} minimum={0} maximum={100} step={1} className="alpha-range" style={{ '--alpha-color': cssRgb(formatOklch({ ...resolved, alpha: 1 })) } as React.CSSProperties} onChange={(alpha) => update({ alpha: alpha / 100 })} />
        <div className="oklch-channels">
          <ChannelInput label="L" value={resolved.l * 100} maximum={100} onChange={(l) => update({ l: l / 100 })} />
          <ChannelInput label="C" value={resolved.c} maximum={0.3} step={0.001} onChange={(c) => update({ c })} />
          <ChannelInput label="H" value={resolved.h} maximum={360} onChange={(h) => update({ h })} />
          <ChannelInput label="A" value={alpha * 100} maximum={100} onChange={(alpha) => update({ alpha: alpha / 100 })} />
        </div>
        <input className="color-value-input" type="text" aria-label={`${label} color`} value={value} onChange={(event) => workspaceController.setParameter(parameterKey, event.currentTarget.value)} />
      </div>
    </details>
  </div>
}

function PickerRange({ label, short, value, minimum, maximum, step, className, style, onChange }: { label: string; short: string; value: number; minimum: number; maximum: number; step: number; className: string; style?: React.CSSProperties; onChange(value: number): void }) {
  return <label className="picker-range"><span>{short}</span><input aria-label={label} className={className} style={style} type="range" min={minimum} max={maximum} step={step} value={value} onChange={(event) => onChange(event.currentTarget.valueAsNumber)} /><output>{formatPickerNumber(value)}</output></label>
}

function ChannelInput({ label, value, maximum, step = 1, onChange }: { label: string; value: number; maximum: number; step?: number; onChange(value: number): void }) {
  return <label><span>{label}</span><input aria-label={`OKLCH ${label}`} type="number" min={0} max={maximum} step={step} value={Number(value.toFixed(step < 1 ? 3 : 1))} onChange={(event) => onChange(event.currentTarget.valueAsNumber)} /></label>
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
function formatPickerNumber(value: number) { return value < 1 ? value.toFixed(3) : String(Math.round(value)) }

function oklchGamutPath(hue: number) {
  let points: string[] = []
  for (let index = 0; index <= 32; index++) {
    let lightness = 1 - index / 32
    let low = 0
    let high = 0.3
    for (let iteration = 0; iteration < 10; iteration++) {
      let chroma = (low + high) / 2
      if (isInSrgbGamut(oklch(lightness, chroma, hue))) low = chroma
      else high = chroma
    }
    points.push(`${index === 0 ? 'M' : 'L'} ${(low / 0.3 * 100).toFixed(2)} ${(index / 32 * 100).toFixed(2)}`)
  }
  return points.join(' ')
}
