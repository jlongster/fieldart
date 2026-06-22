import { EditorSelection, EditorState, StateEffect, StateField } from '@codemirror/state'
import { defaultHighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { javascript } from '@codemirror/lang-javascript'
import {
  drawSelection,
  EditorView,
  lineNumbers,
  keymap,
} from '@codemirror/view'

import { selectionContext } from './code-inspector.ts'

export interface CodeMirrorInspector {
  view: EditorView
  getSource(): string
  setSource(source: string): void
  destroy(): void
}

const setContext = StateEffect.define<ContextConfig>()

interface ContextConfig {
  studyName: string
  url: string
  onStatus(message: string): void
  onRun(): void
}

const contextConfig = StateField.define<ContextConfig>({
  create: () => ({ studyName: '', url: '', onStatus: () => {}, onRun: () => {} }),
  update(value, transaction) {
    for (let effect of transaction.effects) if (effect.is(setContext)) return effect.value
    return value
  },
})

export function createCodeMirrorInspector(options: {
  parent?: HTMLElement
  source: string
  studyName: string
  url: string
  onStatus(message: string): void
  onRun(): void
}): CodeMirrorInspector {
  let copyButton = document.createElement('button')
  copyButton.type = 'button'
  copyButton.textContent = '⧉'
  copyButton.title = 'Copy selected context'
  copyButton.setAttribute('aria-label', 'Copy selected context')
  copyButton.className = 'cm-copy-context-button'
  copyButton.hidden = true
  let state = EditorState.create({
    doc: options.source,
    selection: EditorSelection.cursor(0),
    extensions: [
      javascript(),
      syntaxHighlighting(defaultHighlightStyle),
      lineNumbers(),
      drawSelection(),
      contextConfig,
      keymap.of([{ key: 'Mod-Enter', run: () => { options.onRun(); return true } }]),
      EditorView.updateListener.of((update) => {
        if (!update.selectionSet && !update.docChanged && !update.viewportChanged) return
        let selection = update.state.selection.main
        copyButton.hidden = selection.empty
        if (!selection.empty) {
          let block = update.view.lineBlockAt(selection.from)
          copyButton.style.top = `${block.top}px`
        }
      }),
      fieldnoteTheme,
    ],
  })
  let view = new EditorView({ state, parent: options.parent })
  Object.assign(view.dom, { fieldnoteView: view })
  view.dom.append(copyButton)
  copyButton.addEventListener('mousedown', (event) => event.preventDefault())
  copyButton.addEventListener('click', async () => {
    let selection = view.state.selection.main
    if (selection.empty) return
    let startLine = view.state.doc.lineAt(selection.from).number
    let endLine = view.state.doc.lineAt(selection.to).number
    let config = view.state.field(contextConfig)
    try {
      await navigator.clipboard.writeText(selectionContext({
        studyName: config.studyName,
        source: view.state.doc.toString(),
        selection: { startLine, endLine, text: view.state.sliceDoc(selection.from, selection.to) },
        url: config.url,
      }))
      config.onStatus(`Copied context for lines ${startLine}-${endLine}`)
    } catch (error) {
      config.onStatus(error instanceof Error ? `Copy failed: ${error.message}` : 'Copy failed')
    }
  })
  view.dispatch({ effects: setContext.of(options) })
  return {
    view,
    getSource: () => view.state.doc.toString(),
    setSource(source) {
      if (source === view.state.doc.toString()) return
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: source } })
    },
    destroy: () => view.destroy(),
  }
}

const fieldnoteTheme = EditorView.theme({
  '&': { height: '100%', backgroundColor: 'var(--editor-surface)', color: 'var(--editor-text)', fontSize: '10.5px' },
  '.cm-scroller': { overflow: 'auto', fontFamily: "'SFMono-Regular', Consolas, 'Liberation Mono', monospace", lineHeight: '1.58' },
  '.cm-content': { padding: '16px 0 32px' },
  '.cm-gutters': { backgroundColor: 'var(--editor-gutter-surface)', color: 'var(--editor-gutter-text)', borderRight: '1px solid var(--editor-gutter-border)' },
  '.cm-lineNumbers .cm-gutterElement': { padding: '0 8px 0 10px' },
  '.cm-selectionBackground, &.cm-focused .cm-selectionBackground': { backgroundColor: 'var(--editor-selection) !important' },
  '.cm-cursor': { borderLeftColor: 'var(--editor-cursor)' },
  '.cm-copy-context-button': { position: 'absolute', zIndex: 20, left: 0, width: '38px', height: '16.59px', padding: 0, border: 0, background: 'var(--editor-gutter-surface)', color: 'var(--editor-action-text)', cursor: 'pointer', fontSize: '11px', lineHeight: 1 },
})
