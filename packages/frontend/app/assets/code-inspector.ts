export interface SourceSelection {
  startLine: number
  endLine: number
  text: string
}

export async function formatArtworkSource(source: string): Promise<string> {
  let [{ format }, { default: babelPlugin }, { default: estreePlugin }] = await Promise.all([
    import('prettier/standalone'),
    import('prettier/plugins/babel'),
    import('prettier/plugins/estree'),
  ])
  return format(source, {
    parser: 'babel',
    plugins: [babelPlugin, estreePlugin],
    printWidth: 80,
    semi: false,
    singleQuote: true,
    trailingComma: 'all',
  })
}

export function sourceSelection(root: HTMLElement, selection: Selection | null): SourceSelection | undefined {
  if (!selection || selection.isCollapsed || !selection.rangeCount) return
  let range = selection.getRangeAt(0)
  if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) return
  let before = document.createRange()
  before.selectNodeContents(root)
  before.setEnd(range.startContainer, range.startOffset)
  let through = document.createRange()
  through.selectNodeContents(root)
  through.setEnd(range.endContainer, range.endOffset)
  return {
    startLine: before.toString().split('\n').length,
    endLine: through.toString().split('\n').length,
    text: range.toString(),
  }
}

export function selectionContext(input: {
  studyName: string
  source: string
  selection: SourceSelection
  url: string
}): string {
  let lines = input.source.split('\n')
  let contextStart = Math.max(1, input.selection.startLine - 3)
  let contextEnd = Math.min(lines.length, input.selection.endLine + 3)
  let context = lines.slice(contextStart - 1, contextEnd)
    .map((line, index) => `${String(contextStart + index).padStart(4)} | ${line}`)
    .join('\n')
  return `Fieldnote study: ${input.studyName}
Selected lines: ${input.selection.startLine}-${input.selection.endLine}
Study URL: ${input.url}

Selected source:
\`\`\`js
${input.selection.text}
\`\`\`

Surrounding context:
\`\`\`text
${context}
\`\`\``
}
