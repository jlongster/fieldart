import { runAgent, type Message } from '../../worker/src/agent.ts'
import { parseModelResult } from '../../worker/src/model.ts'
import { systemPrompt } from '../../worker/src/system-prompt.ts'
import { artworkTools } from '../../worker/src/tools.ts'
import { evalCases, type EvalCase } from './cases.ts'
import { EvalExecutor } from './executor.ts'

const endpoint = process.env.FIELDART_EVAL_ENDPOINT ?? 'http://localhost:8787/api/eval/model'

interface CaseReport {
  name: string
  passed: boolean
  failures: string[]
  steps: number
  toolCalls: number
  toolErrors: number
  ms: number
}

async function callModel(messages: Message[]) {
  let lastError: Error | undefined
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, attempt * 2000))
    let response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'system', content: systemPrompt }, ...messages], tools: artworkTools }),
    })
    if (response.ok) return parseModelResult(await response.json())
    lastError = new Error(`Model endpoint failed (${response.status}): ${(await response.text()).slice(0, 200)}`)
    if (response.status < 500) break
  }
  throw lastError ?? new Error('Model endpoint failed')
}

async function runCase(evalCase: EvalCase): Promise<CaseReport> {
  let startedAt = performance.now()
  let executor = new EvalExecutor(evalCase.source)
  await executor.initialize()
  let steps = 0
  let toolCalls = 0
  let toolErrors = 0
  let failures: string[] = []
  let messages: Message[] = [
    {
      role: 'user',
      content: `This conversation edits the artwork below.\n\nCurrent artwork.js:\n\`\`\`ts\n${evalCase.source}\n\`\`\`\n\nCurrent parameter values: ${JSON.stringify(executor.parameters)}`,
    },
    { role: 'user', content: evalCase.instruction },
  ]
  try {
    await runAgent(
      {
        callModel: (history) => {
          steps++
          return callModel(history)
        },
        executeTool: async (request) => {
          toolCalls++
          let outcome = await executor.executeTool(request)
          if (!outcome.ok) toolErrors++
          return outcome
        },
        emit: () => {},
        persist: () => {},
        isAborted: () => false,
      },
      'ses_eval',
      messages,
    )
  } catch (error) {
    failures.push(`agent loop failed: ${error instanceof Error ? error.message : String(error)}`)
  }
  failures.push(...evalCase.assert({ source: executor.source, parameters: executor.parameters }))
  return { name: evalCase.name, passed: failures.length === 0, failures, steps, toolCalls, toolErrors, ms: Math.round(performance.now() - startedAt) }
}

let filter = process.argv[2]
let cases = filter ? evalCases.filter((c) => c.name.includes(filter)) : evalCases
if (cases.length === 0) {
  console.error(`No cases match: ${filter}`)
  process.exit(1)
}

console.log(`Running ${cases.length} eval case(s) against ${endpoint}\n`)
let reports: CaseReport[] = []
for (let evalCase of cases) {
  let report = await runCase(evalCase)
  reports.push(report)
  let status = report.passed ? 'PASS' : 'FAIL'
  console.log(`${status}  ${report.name}  (${report.steps} steps, ${report.toolCalls} tools, ${report.toolErrors} tool errors, ${report.ms}ms)`)
  for (let failure of report.failures) console.log(`      - ${failure}`)
}

let passed = reports.filter((report) => report.passed).length
console.log(`\n${passed}/${reports.length} passed · ${reports.reduce((sum, r) => sum + r.toolErrors, 0)} tool errors · ${Math.round(reports.reduce((sum, r) => sum + r.ms, 0) / 1000)}s total`)
process.exit(passed === reports.length ? 0 : 1)
