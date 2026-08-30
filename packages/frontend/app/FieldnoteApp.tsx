import { useAtomValue } from 'jotai'
import { PatchDiff } from '@pierre/diffs/react'
import { Fragment, memo, useRef, useState } from 'react'
import { Streamdown } from 'streamdown'

import type { NumberParameterDefinition, StudyParameterDefinition, StudyParameters } from './study-definition.ts'
import { workspaceController } from './workspace-controller.ts'
import { updateWorkspace, workspaceAtom } from './workspace-state.ts'
import { color, isInSrgbGamut, oklch, parseColor, toOklch } from './generative/color.ts'
import { conversationFromEvents, reasoningSummary, type ConversationMessage, type ConversationPart, type ConversationEvent } from './assets/conversation-events.ts'
import { conversationDisplayItems, type ConversationActivityPart } from './assets/conversation-display.ts'
import { baseThemeVariables, semanticColorMappings, type ArtworkTheme, type ThemeColorOverrides, type ThemeConfiguration } from './assets/color/artwork-theme.ts'
import { analyzeArtworkTint, artworkChromaReference, effectiveTintAmount, tintStrengthMultiplier } from './assets/color/artwork-tint.ts'
import './styles.css'

export function FieldnoteApp() {
  let state = useAtomValue(workspaceAtom)
  let definitions = state.definition?.parameters ?? {}
  let groups = parameterGroups(definitions)
  return (
    <main className="workspace">
      <div className={`body-grid ${state.showCode || state.showConversation || state.showColors ? 'with-side-panel' : ''}`}>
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
              <button onClick={() => workspaceController.toggleCode()}>Code</button>
              <button onClick={() => workspaceController.toggleConversation()}>Conversation</button>
              <button onClick={() => workspaceController.toggleColors()}>Colors</button>
            </div>
          </div>
          <ArtworkPrompt id="artwork-prompt" text={state.promptText} pending={state.promptPending} ready={Boolean(state.definition)} inactive={state.showConversation} focusTargetID="conversation-artwork-prompt" />
          {groups.map(([group, entries]) => <ControlGroup key={group} title={group}>
            {entries.filter(([key]) => key !== 'seed').map(([key, definition]) => <ParameterControl key={key} parameterKey={key} definition={definition} value={state.parameters[key]} />)}
          </ControlGroup>)}
          <ControlGroup title="Variation"><button onClick={() => workspaceController.newSeed()}>New seed</button></ControlGroup>
          <div className="bottom-actions">
            <button onClick={() => workspaceController.setParameters({ ...(state.definition ? defaults(state.definition.parameters) : {}) })}>Reset</button>
            <button className="primary" onClick={() => workspaceController.exportPng()}>Export</button>
          </div>
          <p className="export-detail">3300 × 5100 px · sRGB PNG</p>
          <button className="debug-action" onClick={() => workspaceController.toggleDebug()}>Debug</button>
        </aside>
        {state.showCode && <CodePanel codeStatus={state.codeStatus} />}
        {state.showConversation && <ConversationPanel events={state.conversationEvents} status={state.conversationStatus} resetting={state.conversationResetting} themeMode={state.themeMode} promptText={state.promptText} promptPending={state.promptPending} promptReady={Boolean(state.definition)} />}
        {state.showColors && <ColorsPanel mode={state.themeMode} temperature={state.themeTemperature} chroma={state.themeChroma} chromaFactor={state.themeChromaFactor} tintAmount={state.themeTintAmount} overrides={state.themeColorOverrides} configuration={state.themeConfiguration} />}
      </div>
      {state.showDebug && <DebugPanel />}
    </main>
  )
}

function ConversationPanel({ events, status, resetting, themeMode, promptText, promptPending, promptReady }: { events: ConversationEvent[]; status: string; resetting: boolean; themeMode: 'light' | 'dark'; promptText: string; promptPending: boolean; promptReady: boolean }) {
  let messages = conversationFromEvents(events)
  let items = conversationDisplayItems(messages)
  return <section aria-label="OpenCode conversation" className="conversation-panel">
    <header><strong>Conversation</strong><div className="conversation-actions"><button aria-label="Export session" onClick={() => workspaceController.exportSession()}>Export</button><button disabled={resetting} onClick={() => workspaceController.resetConversation()}>Reset</button><button onClick={() => workspaceController.toggleConversation()}>Close</button></div></header>
    <div className="conversation-list" ref={workspaceController.setConversationList}>
      <div className="conversation-content" ref={workspaceController.setConversationContent}>
        {status && <p className="conversation-status">{status}</p>}
        {items.map((item) => item.type === 'user'
          ? <UserMessage key={item.id} message={item.message} />
          : item.type === 'text'
            ? <AssistantText key={item.id} part={item.part} />
            : <ActivityGroup key={item.id} entries={item.entries} themeMode={themeMode} />)}
      </div>
    </div>
    <div className="conversation-prompt">
      <ArtworkPrompt id="conversation-artwork-prompt" text={promptText} pending={promptPending} ready={promptReady} />
    </div>
  </section>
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

const ActivityGroup = memo(function ActivityGroup({ entries, themeMode }: { entries: Array<{ id: string; part: ConversationActivityPart }>; themeMode: 'light' | 'dark' }) {
  let [expanded, setExpanded] = useState(false)
  let hidden = entries.slice(0, -5)
  let visible = entries.slice(-5)
  return <section className="conversation-activity-group" aria-label="Thoughts and tool calls">
    {hidden.length > 0 && !expanded && <button className="conversation-activity-more" onClick={() => setExpanded(true)}><span className="conversation-activity-icon" aria-hidden="true">+</span><span className="conversation-activity-label">{hidden.length} more thoughts and tool calls</span></button>}
    {expanded && hidden.map((entry) => <ActivityItem key={entry.id} part={entry.part} themeMode={themeMode} />)}
    {visible.map((entry) => <ActivityItem key={entry.id} part={entry.part} themeMode={themeMode} />)}
  </section>
})

function ActivityItem({ part, themeMode }: { part: ConversationActivityPart; themeMode: 'light' | 'dark' }) {
  return <div className={`conversation-activity-item conversation-activity-${part.type}`}>
    <ConversationPartView part={part} themeMode={themeMode} />
  </div>
}

function ConversationPartView({ part, themeMode = 'light' }: { part: ConversationPart; themeMode?: 'light' | 'dark' }) {
  if (part.type === 'tool') return <ToolPart part={part} themeMode={themeMode} />
  if (part.type === 'reasoning') return <ReasoningPart part={part} />
  if (!part.text) return part.streaming ? <span className={`conversation-${part.type}-pending`} aria-label={`${part.type} in progress`} /> : null
  return <div className={`conversation-part conversation-${part.type}`}>
    <Markdown text={part.text} streaming={part.streaming} />
  </div>
}

function ReasoningPart({ part }: { part: Extract<ConversationPart, { type: 'reasoning' }> }) {
  let summary = reasoningSummary(part.text)
  return <details className="conversation-disclosure conversation-reasoning-details">
    <summary><span>{summary.title ?? 'Thought'}</span></summary>
    <div className="conversation-reasoning-content">
      {summary.body ? <Markdown text={summary.body} streaming={part.streaming} /> : <span className="conversation-reasoning-pending" aria-label="Reasoning in progress" />}
    </div>
  </details>
}

function ToolPart({ part, themeMode }: { part: Extract<ConversationPart, { type: 'tool' }>; themeMode: 'light' | 'dark' }) {
  return <details className={`conversation-disclosure conversation-tool conversation-tool-details ${part.status}`}>
    <summary><span>{part.name}</span></summary>
    {part.text && <div className="conversation-tool-output">
      {part.name === 'read' && part.status === 'completed'
        ? <pre className="conversation-read-output"><code>{part.text}</code></pre>
        : part.name === 'edit' && part.edit
          ? <><EditToolDiff edit={part.edit} themeMode={themeMode} />{part.status === 'error' && <p className="conversation-tool-error">{part.text}</p>}</>
          : part.status === 'error'
            ? <p className="conversation-tool-error">{part.text}</p>
          : <Markdown text={part.text} streaming={part.status === 'running'} />}
      {part.status === 'completed' && part.validationError && <p className="conversation-tool-warning">Validation failed: {part.validationError}</p>}
    </div>}
  </details>
}

function EditToolDiff({ edit, themeMode }: { edit: { path: string; patch: string; additions?: number; deletions?: number }; themeMode: 'light' | 'dark' }) {
  return <div className="conversation-edit-diff">
    <PatchDiff
      patch={edit.patch}
      options={{
        diffStyle: 'unified', diffIndicators: 'bars', disableFileHeader: true, overflow: 'wrap', themeType: themeMode,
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

function ArtworkPrompt({ id, text, pending, ready, inactive = false, focusTargetID }: { id: string; text: string; pending: boolean; ready: boolean; inactive?: boolean; focusTargetID?: string }) {
  let disabled = pending || !ready || inactive
  return <form className={`artwork-prompt ${disabled ? 'disabled' : ''} ${pending ? 'processing' : ''}`} onSubmit={(event) => { event.preventDefault(); workspaceController.promptArtwork() }}>
    <label className="sr-only" htmlFor={id}>Describe how to change the artwork</label>
    <textarea
      id={id}
      rows={1}
      value={text}
      disabled={disabled}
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
    {inactive && focusTargetID && <button type="button" className="artwork-prompt-redirect" aria-label="Focus conversation prompt" onClick={() => focusPrompt(focusTargetID)} />}
  </form>
}

function focusPrompt(id: string) {
  let input = document.getElementById(id)
  input?.focus()
  if (!input || matchMedia('(prefers-reduced-motion: reduce)').matches) return
  input.closest('.artwork-prompt')?.animate([
    { transform: 'translateY(0)', easing: 'cubic-bezier(0.16, 0.8, 0.3, 1)' },
    { transform: 'translateY(-44px)', offset: 0.18, easing: 'cubic-bezier(0.7, 0, 0.84, 0.2)' },
    { transform: 'translateY(0)', offset: 0.36, easing: 'cubic-bezier(0.16, 0.8, 0.3, 1)' },
    { transform: 'translateY(-25px)', offset: 0.51, easing: 'cubic-bezier(0.7, 0, 0.84, 0.2)' },
    { transform: 'translateY(0)', offset: 0.66, easing: 'cubic-bezier(0.16, 0.8, 0.3, 1)' },
    { transform: 'translateY(-12px)', offset: 0.77, easing: 'cubic-bezier(0.7, 0, 0.84, 0.2)' },
    { transform: 'translateY(0)', offset: 0.88, easing: 'cubic-bezier(0.16, 0.8, 0.3, 1)' },
    { transform: 'translateY(-4px)', offset: 0.94, easing: 'cubic-bezier(0.7, 0, 0.84, 0.2)' },
    { transform: 'translateY(0)' },
  ], { duration: 1500 })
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
    <header><div><strong>Code</strong></div><div className="code-actions">
      <button onClick={() => workspaceController.runDraft()}>Run</button>
      <button onClick={() => workspaceController.formatSource()}>Format</button>
      <button onClick={() => workspaceController.toggleCode()}>Close</button>
    </div></header>
    <div aria-label="CodeMirror source inspector" className="code-mirror-host" ref={codeMirrorHostRef} />
    {codeStatus && <p className="code-status" aria-live="polite">{codeStatus}</p>}
  </section>
}

function ColorsPanel({ mode, temperature, chroma, chromaFactor, tintAmount, overrides, configuration }: { mode: ArtworkTheme['mode']; temperature: number; chroma: number; chromaFactor: number; tintAmount: number; overrides: ThemeColorOverrides; configuration: ThemeConfiguration }) {
  let [selectedTool, setSelectedTool] = useState<'color' | 'tinting'>('color')
  let [selectedMode, setSelectedMode] = useState<ArtworkTheme['mode']>(mode)
  let [tintSample, setTintSample] = useState('oklch(70% 0.100 0)')
  let families = ['gray', 'red', 'amber']
  let steps = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100]
  let variables = baseThemeVariables(selectedMode, overrides)
  return <section aria-label="Development tools" className="colors-panel">
    <header><div className="devtool-heading"><strong>Devtool:</strong><select aria-label="Devtool" value={selectedTool} onChange={(event) => setSelectedTool(event.currentTarget.value as 'color' | 'tinting')}><option value="color">Color</option><option value="tinting">Tinting</option></select></div><button onClick={() => workspaceController.toggleColors()}>Close</button></header>
    <div className="colors-panel-content">
      {selectedTool === 'color' ? <>
      <div className="colors-mode-switch" aria-label="Color theme mode">
        <button className={selectedMode === 'light' ? 'selected' : ''} onClick={() => setSelectedMode('light')}>Light</button>
        <button className={selectedMode === 'dark' ? 'selected' : ''} onClick={() => setSelectedMode('dark')}>Dark</button>
      </div>
      <section className="colors-devtool-section">
        <h2>Base palette</h2>
        <div className="theme-color-table-wrap"><table className="theme-color-table">
          <thead><tr><th scope="col">Hue</th>{steps.map((step) => <th key={step} scope="col">{step}</th>)}</tr></thead>
          <tbody>{families.map((family) => <tr key={family}>
            <th scope="row">{family}</th>
            {steps.map((step) => {
              let name = `--${family}-${step}`
              return <td key={step}><ThemeColorControl mode={selectedMode} name={name} value={variables[name]} /></td>
            })}
          </tr>)}</tbody>
        </table></div>
      </section>
      <section className="colors-devtool-section">
        <h2>Semantic colors</h2>
        <div className="semantic-color-list">
          {Object.entries(semanticColorMappings[selectedMode]).map(([name, mapping]) => <div className="semantic-color-row" key={name}>
            <span className="semantic-color-swatch" style={{ background: mapping.alpha === undefined ? variables[mapping.primitive] : `color-mix(in oklch, ${variables[mapping.primitive]} ${mapping.alpha * 100}%, transparent)` }} />
            <code>{name.replace(/^--/, '')}</code>
            <span>{mapping.primitive.replace(/^--/, '')}{mapping.alpha === undefined ? '' : ` / ${mapping.alpha}`}</span>
          </div>)}
        </div>
      </section>
      <section className="colors-devtool-section">
        <h2>Temperature bias</h2>
        <TemperatureModeControl mode={selectedMode} value={configuration[selectedMode]} />
      </section>
      </> : <TintingDevtool value={tintSample} onChange={setTintSample} mode={mode} temperature={temperature} chroma={chroma} chromaFactor={chromaFactor} tintAmount={tintAmount} bias={configuration[mode]} />}
    </div>
  </section>
}

function TintingDevtool({ value, onChange, mode, temperature, chroma, chromaFactor, tintAmount, bias }: { value: string; onChange(value: string): void; mode: ArtworkTheme['mode']; temperature: number; chroma: number; chromaFactor: number; tintAmount: number; bias: ThemeConfiguration['light'] }) {
  let resolved = safeOklch(value)
  let samples = Array.from({ length: 20 }, (_, index) => {
    let hue = index * 360 / 19
    let sample = formatOklch({ l: resolved.l, c: resolved.c, h: hue })
    let rgb = color(sample)
    let tint = analyzeArtworkTint([{ r: rgb.r * 255, g: rgb.g * 255, b: rgb.b * 255, count: 1 }])
    return { hue, sample, tint, amount: effectiveTintAmount(tint, bias) }
  })
  let width = 400
  let height = 210
  let inset = { top: 14, right: 10, bottom: 28, left: 32 }
  let plotWidth = width - inset.left - inset.right
  let plotHeight = height - inset.top - inset.bottom
  let x = (index: number) => inset.left + index / (samples.length - 1) * plotWidth
  let y = (temperature: number) => inset.top + (1 - (temperature + 1) / 2) * plotHeight
  let temperatureLine = samples.map((sample, index) => `${index === 0 ? 'M' : 'L'} ${x(index).toFixed(2)} ${y(sample.tint.temperature).toFixed(2)}`).join(' ')
  let amountLine = samples.map((sample, index) => `${index === 0 ? 'M' : 'L'} ${x(index).toFixed(2)} ${y(sample.amount * 2 - 1).toFixed(2)}`).join(' ')
  let chromaSteps = [0.02, 0.06, 0.1, 0.14, 0.18]
  let heatmap = chromaSteps.flatMap((sampleChroma, row) => Array.from({ length: 24 }, (_, column) => {
    let hue = column * 360 / 24
    let sample = formatOklch({ l: resolved.l, c: sampleChroma, h: hue })
    let rgb = color(sample)
    let tint = analyzeArtworkTint([{ r: rgb.r * 255, g: rgb.g * 255, b: rgb.b * 255, count: 1 }])
    return { row, column, hue, sampleChroma, sample, amount: effectiveTintAmount(tint, bias) }
  }))
  return <div className="tinting-devtool">
    <section className="colors-devtool-section">
      <h2>Current artwork</h2>
      <div className="tinting-metrics">
        <div><span>Mode</span><strong>{mode}</strong></div><div><span>Temperature</span><strong>{temperature.toFixed(3)}</strong></div>
        <div><span>Mean chroma</span><strong>{chroma.toFixed(3)}</strong></div><div><span>Chroma factor</span><strong>{chromaFactor.toFixed(3)}</strong></div>
        <div><span>Strength</span><strong>{bias.strength.toFixed(2)}</strong></div><div><span>Multiplier</span><strong>{tintStrengthMultiplier({ blueYellow: 0, temperature, chroma, chromaFactor }).toFixed(2)}x</strong></div>
        <div><span>Final tint</span><strong>{tintAmount.toFixed(3)}</strong></div><div><span>Chroma max</span><strong>{artworkChromaReference.toFixed(2)}</strong></div>
      </div>
    </section>
    <section className="colors-devtool-section">
      <h2>Sample color</h2>
      <div className="tinting-sample-control">
        <OklchPicker id="tinting-sample" label="Tinting sample" title="Tinting sample" value={value} lockHue onChange={onChange} />
        <div><strong>L {Math.round(resolved.l * 100)}</strong><span>C {resolved.c.toFixed(3)} · hue varies 0–360°</span></div>
      </div>
    </section>
    <section className="colors-devtool-section">
      <h2>Response across hue</h2>
      <div className="tinting-legend"><span className="temperature-key">Temperature</span><span className="amount-key">Final tint</span></div>
      <svg className="temperature-graph" role="img" aria-label="Temperature across twenty hue samples" viewBox={`0 0 ${width} ${height}`}>
        <line className="temperature-axis" x1={inset.left} x2={width - inset.right} y1={y(1)} y2={y(1)} />
        <line className="temperature-axis temperature-zero" x1={inset.left} x2={width - inset.right} y1={y(0)} y2={y(0)} />
        <line className="temperature-axis" x1={inset.left} x2={width - inset.right} y1={y(-1)} y2={y(-1)} />
        <text x="3" y={y(1) + 3}>+1</text><text x="9" y={y(0) + 3}>0</text><text x="3" y={y(-1) + 3}>-1</text>
        <text x={width - 2} y={y(1) + 3} textAnchor="end">1</text><text x={width - 2} y={y(0) + 3} textAnchor="end">.5</text><text x={width - 2} y={y(-1) + 3} textAnchor="end">0</text>
        <path className="temperature-line" d={temperatureLine} />
        <path className="tint-amount-line" d={amountLine} />
        {samples.map((sample, index) => <g key={sample.hue}>
          <circle cx={x(index)} cy={y(sample.tint.temperature)} r="4" fill={sample.sample} />
          <title>{`${sample.hue}° · temperature ${sample.tint.temperature.toFixed(3)} · chroma ${sample.tint.chroma.toFixed(3)} · multiplier ${tintStrengthMultiplier(sample.tint).toFixed(2)}x · tint ${sample.amount.toFixed(3)}`}</title>
        </g>)}
        {[0, 90, 180, 270, 360].map((hue) => <text key={hue} className="temperature-hue-label" x={inset.left + hue / 360 * plotWidth} y={height - 7} textAnchor={hue === 0 ? 'start' : hue === 360 ? 'end' : 'middle'}>{hue}°</text>)}
      </svg>
      <div className="temperature-sample-list">{samples.map((sample) => <div key={sample.hue}><span style={{ background: sample.sample }} /><code>{sample.hue.toFixed(0)}°</code><output>T {sample.tint.temperature.toFixed(2)} · C {sample.tint.chroma.toFixed(2)} · {sample.amount.toFixed(2)}</output></div>)}</div>
    </section>
    <section className="colors-devtool-section">
      <h2>Tint by hue and chroma</h2>
      <p className="tinting-description">Opacity shows final tint amount at {bias.strength.toFixed(2)} strength. Rows increase in chroma.</p>
      <div className="tint-heatmap" style={{ gridTemplateColumns: `34px repeat(24, 1fr)` }}>
        {chromaSteps.map((step, row) => <Fragment key={step}><code>C {step.toFixed(2)}</code>{heatmap.filter((cell) => cell.row === row).map((cell) => <span key={`${cell.row}-${cell.column}`} style={{ background: `color-mix(in oklch, ${bias.cool.c === 0 ? 'transparent' : `oklch(70% ${bias.cool.c} ${bias.cool.h})`} ${cell.amount * 100}%, var(--surface-offset))` }} title={`${cell.hue.toFixed(0)}° · C ${cell.sampleChroma.toFixed(2)} · tint ${cell.amount.toFixed(3)}`} />)}</Fragment>)}
      </div>
    </section>
  </div>
}

function ThemeColorControl({ mode, name, value }: { mode: ArtworkTheme['mode']; name: string; value: string }) {
  let label = name.replace(/^--/, '')
  return <OklchPicker id={`${mode}-${label}`} label={`${mode} ${label}`} title={label} value={value} onChange={(next) => {
    let parsed = safeOklch(next)
    workspaceController.setThemeColor(mode, name, { l: parsed.l * 100, c: parsed.c, h: parsed.h })
  }} />
}

function TemperatureModeControl({ mode, value }: { mode: ArtworkTheme['mode']; value: ThemeConfiguration['light'] }) {
  return <div className="temperature-mode-control">
    <h3>{mode}</h3>
    <label className="temperature-strength"><span>Strength</span><input aria-label={`${mode} temperature strength`} type="range" min={0} max={2} step={0.01} value={value.strength} onChange={(event) => workspaceController.setThemeConfiguration(mode, { strength: event.currentTarget.valueAsNumber })} /><output>{value.strength.toFixed(2)}</output></label>
    <TemperatureTargetControl mode={mode} value={value.cool} />
  </div>
}

function TemperatureTargetControl({ mode, value }: { mode: ArtworkTheme['mode']; value: { c: number; h: number } }) {
  let display = formatOklch({ l: 0.7, ...value })
  return <div className="temperature-target-row">
    <span>Cool</span>
    <OklchPicker id={`${mode}-cool`} label={`${mode} cool temperature`} title={`${mode} cool`} value={display} lockLightness onChange={(next) => {
      let parsed = safeOklch(next)
      workspaceController.setThemeConfiguration(mode, { cool: { c: parsed.c, h: parsed.h } })
    }} />
    <code>{value.h.toFixed(0)}° · {value.c.toFixed(3)}</code>
  </div>
}

function codeMirrorHostRef(node: HTMLDivElement | null) {
  if (node) workspaceController.mountCodeMirror(node)
  else workspaceController.unmountCodeMirror()
}

function ControlGroup({ title, children }: React.PropsWithChildren<{ title: string }>) {
  return <fieldset><legend className="eyebrow">{title}</legend><div className="control-group">{children}</div></fieldset>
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
    <OklchPicker id={parameterKey} label={label} title="OKLCH" value={value} onChange={(next) => workspaceController.setParameter(parameterKey, next)} />
  </div>
}

function OklchPicker({ id, label, title, value, lockLightness = false, lockHue = false, onChange }: { id: string; label: string; title: string; value: string; lockLightness?: boolean; lockHue?: boolean; onChange(value: string): void }) {
  let resolved = safeOklch(value)
  let alpha = resolved.alpha ?? 1
  let update = (next: { l?: number; c?: number; h?: number; alpha?: number }) => onChange(formatOklch({ ...resolved, ...next, ...(lockLightness ? { l: resolved.l } : {}), ...(lockHue ? { h: resolved.h } : {}) }))
  let updatePlane = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.type === 'pointermove' && event.buttons === 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    let bounds = event.currentTarget.getBoundingClientRect()
    update({ c: clamp((event.clientX - bounds.left) / bounds.width, 0, 1) * 0.3, ...(lockLightness ? {} : { l: 1 - clamp((event.clientY - bounds.top) / bounds.height, 0, 1) }) })
  }
  let gamut = isInSrgbGamut(oklch(resolved.l, resolved.c, resolved.h, alpha))
  let gamutPath = oklchGamutPath(resolved.h)
  return <ColorPopover label={`Open ${label} color picker`} swatch={cssRgb(value)} className="theme-color-popover">
    <div className="color-picker-head"><strong>{title}</strong><span className={gamut ? 'gamut-ok' : 'gamut-mapped'}>{lockLightness ? `L ${Math.round(resolved.l * 100)} locked` : lockHue ? `H ${Math.round(resolved.h)} locked` : gamut ? 'sRGB' : 'Mapped to sRGB'}</span></div>
    <div aria-label={`${label} lightness and chroma`} className={`oklch-plane ${lockLightness ? 'lightness-locked' : ''}`} style={{ '--picker-hue': resolved.h } as React.CSSProperties} onPointerDown={updatePlane} onPointerMove={updatePlane}>
      <svg aria-hidden="true" className="oklch-gamut-map" viewBox="0 0 100 100" preserveAspectRatio="none">
        <defs><pattern id={`gamut-hatch-${id}`} width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="4" /></pattern></defs>
        <path className="oklch-out-of-gamut" d={`${gamutPath} L 100 100 L 100 0 Z`} fill={`url(#gamut-hatch-${id})`} />
        <path className="oklch-gamut-edge" d={gamutPath} />
      </svg>
      <span className="oklch-plane-cursor" style={{ left: `${Math.min(100, resolved.c / 0.3 * 100)}%`, top: `${(1 - resolved.l) * 100}%`, background: cssRgb(value) }} />
    </div>
    <PickerRange label={`${label} hue`} short="H" value={resolved.h} minimum={0} maximum={360} step={1} className="hue-range" disabled={lockHue} onChange={(h) => update({ h })} />
    <PickerRange label={`${label} alpha`} short="A" value={alpha * 100} minimum={0} maximum={100} step={1} className="alpha-range" style={{ '--alpha-color': cssRgb(formatOklch({ ...resolved, alpha: 1 })) } as React.CSSProperties} onChange={(nextAlpha) => update({ alpha: nextAlpha / 100 })} />
    <div className="oklch-channels">
      <ChannelInput label="L" value={resolved.l * 100} maximum={100} disabled={lockLightness} onChange={(l) => update({ l: l / 100 })} />
      <ChannelInput label="C" value={resolved.c} maximum={0.3} step={0.001} onChange={(c) => update({ c })} />
      <ChannelInput label="H" value={resolved.h} maximum={360} disabled={lockHue} onChange={(h) => update({ h })} />
      <ChannelInput label="A" value={alpha * 100} maximum={100} onChange={(nextAlpha) => update({ alpha: nextAlpha / 100 })} />
    </div>
    <input className="color-value-input" type="text" aria-label={`${label} color`} value={value} onChange={(event) => {
      if (!lockLightness && !lockHue) onChange(event.currentTarget.value)
      else {
        let parsed = safeOklch(event.currentTarget.value)
        update({ l: parsed.l, c: parsed.c, h: parsed.h, alpha: parsed.alpha })
      }
    }} />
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

function PickerRange({ label, short, value, minimum, maximum, step, className, style, disabled = false, onChange }: { label: string; short: string; value: number; minimum: number; maximum: number; step: number; className: string; style?: React.CSSProperties; disabled?: boolean; onChange(value: number): void }) {
  return <label className="picker-range"><span>{short}</span><input aria-label={label} className={className} style={style} disabled={disabled} type="range" min={minimum} max={maximum} step={step} value={value} onChange={(event) => onChange(event.currentTarget.valueAsNumber)} /><output>{formatPickerNumber(value)}</output></label>
}

function ChannelInput({ label, value, maximum, step = 1, disabled = false, onChange }: { label: string; value: number; maximum: number; step?: number; disabled?: boolean; onChange(value: number): void }) {
  return <label><span>{label}</span><input aria-label={`OKLCH ${label}`} disabled={disabled} type="number" min={0} max={maximum} step={step} value={Number(value.toFixed(step < 1 ? 3 : 1))} onChange={(event) => onChange(event.currentTarget.valueAsNumber)} /></label>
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
