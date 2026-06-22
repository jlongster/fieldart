import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { encodeSource } from './source-codec.ts'

test('every slider retains its value and changes the canvas', async ({ page }) => {
  await page.goto('http://localhost:44100')
  await page.waitForFunction(
    () => document.querySelector<HTMLElement>('section[aria-label="Artwork preview"]')?.dataset.ready === 'true',
  )
  let reset = page.getByRole('button', { name: 'Reset', exact: true })
  let controls = page.locator('.controls > fieldset > .control-group > .range-control > input[type="range"]')

  for (let index = 0; index < (await controls.count()); index++) {
    let control = controls.nth(index)
    let before = await canvasDigest(page)
    let minimum = await control.getAttribute('min')
    let maximum = await control.getAttribute('max')
    await control.fill(maximum!)
    await expect(control).toHaveValue(maximum!)
    let maximumDigest = await canvasDigest(page)
    if (maximumDigest === before) {
      await control.fill(minimum!)
      await expect(control).toHaveValue(minimum!)
      expect(await canvasDigest(page)).not.toBe(before)
    }
    await reset.click()
  }
})

test('renders static study identity from URL metadata', async ({ page }) => {
  await page.goto('http://localhost:44100')
  await page.waitForFunction(
    () => document.querySelector<HTMLElement>('section[aria-label="Artwork preview"]')?.dataset.ready === 'true',
  )
  await expect(page.getByLabel('Study identity')).toHaveText('Gaussian density')
  await expect(page).toHaveTitle('Study: Gaussian density')
  await expect(page.getByLabel('Active study')).toHaveCount(0)
  await expect(page.getByText('Seed', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'New seed', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Sweep', exact: true })).toHaveCount(0)
  await expect(page.getByLabel('Ink color', { exact: true })).toHaveValue(/oklch\(/)
})

test('shows the artwork prompt in the sidebar and exposes both submit gestures', async ({ page }) => {
  await page.goto('http://localhost:44100')
  await page.waitForFunction(() => document.querySelector<HTMLElement>('section[aria-label="Artwork preview"]')?.dataset.ready === 'true')
  let prompt = page.getByLabel('Describe how to change the artwork')
  let form = page.locator('.artwork-prompt')
  let controls = page.getByRole('complementary', { name: 'Study controls' })
  let [actionsBounds, formBounds, parametersBounds] = await Promise.all([
    controls.locator('.study-actions').boundingBox(),
    form.boundingBox(),
    controls.locator('fieldset').first().boundingBox(),
  ])
  expect(actionsBounds!.y + actionsBounds!.height).toBeLessThanOrEqual(formBounds!.y)
  expect(formBounds!.y + formBounds!.height).toBeLessThanOrEqual(parametersBounds!.y)

  let generated = `import { defineArtwork, scene } from '@fieldnote/art'\nexport default defineArtwork({ id: 'prompt-result', parameters: {}, create() { return scene({ background: '#d8e8f8' }) } })`
  let requests: Array<{ text: string; sessionID: string }> = []
  let sessionsCreated = 0
  await page.route('http://localhost:8787/api/opencode/session', (route) => {
    sessionsCreated++
    return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ sessionID: 'ses_browser' }) })
  })
  await page.route('http://localhost:8787/api/opencode/prompt', async (route) => {
    requests.push(JSON.parse(route.request().postData()!))
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ sessionID: 'ses_browser', messages: [{ type: 'assistant', content: [{ type: 'text', text: JSON.stringify({ source: generated, parameters: {} }) }] }] }),
    })
  })
  await prompt.fill('Make the marks softer')
  await expect(page.getByRole('button', { name: 'Apply prompt' })).toBeEnabled()
  await prompt.press('Shift+Enter')
  await expect(page.getByRole('heading', { name: 'prompt-result' })).toBeVisible()
  await expect(prompt).toHaveValue('')
  expect(requests).toHaveLength(1)
  expect(requests[0].sessionID).toBe('ses_browser')
  expect(requests[0].text).toContain('Make the marks softer')
  expect(requests[0].text).toContain("id:'gaussian-density'")
  expect(requests[0].text).toContain('@fieldnote/art TYPESCRIPT API DEFINITION')
  expect(new URL(page.url()).searchParams.has('sessionID')).toBe(false)
  expect(await page.evaluate(() => sessionStorage.getItem('fieldnote-artwork-session'))).toContain('ses_browser')

  await prompt.fill('Make it quieter')
  await page.getByRole('button', { name: 'Apply prompt' }).click()
  await expect.poll(() => requests.length).toBe(2)
  expect(requests[1].sessionID).toBe('ses_browser')
  expect(sessionsCreated).toBe(1)
})

test('keeps the current artwork when prompting returns invalid source', async ({ page }) => {
  await page.route('http://localhost:8787/api/opencode/session', (route) => route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ sessionID: 'ses_invalid' }) }))
  await page.route('http://localhost:8787/api/opencode/prompt', (route) => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({ sessionID: 'ses_invalid', messages: [{ type: 'assistant', content: [{ type: 'text', text: 'I could not do that.' }] }] }),
  }))
  await page.goto('http://localhost:44100')
  let source = new URL(page.url()).searchParams.get('source')
  let prompt = page.getByLabel('Describe how to change the artwork')
  await prompt.fill('Break the artwork')
  await page.getByRole('button', { name: 'Apply prompt' }).click()
  await expect(page.getByRole('alert')).toContainText('invalid JSON instructions')
  await expect(prompt).toHaveValue('Break the artwork')
  await expect(page.getByRole('heading', { name: 'Gaussian density' })).toBeVisible()
  expect(new URL(page.url()).searchParams.get('source')).toBe(source)
})

test('applies multiple parameter instructions without changing source', async ({ page }) => {
  await page.route('http://localhost:8787/api/opencode/session', (route) => route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ sessionID: 'ses_parameters' }) }))
  await page.route('http://localhost:8787/api/opencode/prompt', (route) => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({
      sessionID: 'ses_parameters',
      messages: [{ type: 'assistant', content: [{ type: 'text', text: JSON.stringify({ source: null, parameters: { barCount: 8, density: 4 } }) }] }],
    }),
  }))
  await page.goto('http://localhost:44100')
  await page.waitForFunction(() => document.querySelector<HTMLElement>('section[aria-label="Artwork preview"]')?.dataset.ready === 'true')
  let source = new URL(page.url()).searchParams.get('source')
  await page.getByLabel('Describe how to change the artwork').fill('Use fewer, lighter bars')
  await page.getByRole('button', { name: 'Apply prompt' }).click()
  await expect(page.getByLabel('Bars parameter')).toHaveValue('8')
  await expect(page.getByLabel('Peak density parameter')).toHaveValue('4')
  await expect(page.getByRole('region', { name: 'Artwork preview' })).toHaveAttribute('data-ready', 'true')
  expect(new URL(page.url()).searchParams.get('source')).toBe(source)
})

test('applies new source and its parameter instructions together', async ({ page }) => {
  let generated = `import { defineArtwork, scene } from '@fieldnote/art'\nexport default defineArtwork({ id: 'combined-result', parameters: { strength: { type: 'number', label: 'Strength', description: '', group: 'Style', default: 0.2, minimum: 0, maximum: 1, step: 0.1 } }, create({ parameters }) { return scene({ background: parameters.strength > 0.5 ? '#202840' : '#e8e8e8' }) } })`
  await page.route('http://localhost:8787/api/opencode/session', (route) => route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ sessionID: 'ses_combined' }) }))
  await page.route('http://localhost:8787/api/opencode/prompt', (route) => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({
      sessionID: 'ses_combined',
      messages: [{ type: 'assistant', content: [{ type: 'text', text: JSON.stringify({ source: generated, parameters: { strength: 0.8 } }) }] }],
    }),
  }))
  await page.goto('http://localhost:44100')
  await page.getByLabel('Describe how to change the artwork').fill('Replace it and make it strong')
  await page.getByRole('button', { name: 'Apply prompt' }).click()
  await expect(page.getByRole('heading', { name: 'combined-result' })).toBeVisible()
  await expect(page.getByLabel('Strength parameter')).toHaveValue('0.8')
  expect(new URL(page.url()).searchParams.get('name')).toBe('combined-result')
})

test('shows newest prompt changes in a log panel that replaces code', async ({ page }) => {
  let generated = `import { defineArtwork, scene } from '@fieldnote/art'\nexport default defineArtwork({ id: 'logged-result', parameters: { strength: { type: 'number', label: 'Strength', description: '', group: 'Style', default: 0.2, minimum: 0, maximum: 1, step: 0.1 } }, create() { return scene() } })`
  await page.route('http://localhost:8787/api/opencode/session', (route) => route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ sessionID: 'ses_log' }) }))
  let responseIndex = 0
  await page.route('http://localhost:8787/api/opencode/prompt', (route) => {
    let instruction = responseIndex++ === 0
      ? { source: generated, parameters: { strength: 0.8 } }
      : { source: null, parameters: { strength: 0.4 } }
    return route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ sessionID: 'ses_log', messages: [{ type: 'assistant', content: [{ type: 'text', text: JSON.stringify(instruction) }] }] }),
    })
  })
  await page.goto('http://localhost:44100')
  await page.waitForFunction(() => document.querySelector<HTMLElement>('section[aria-label="Artwork preview"]')?.dataset.ready === 'true')
  let prompt = page.getByLabel('Describe how to change the artwork')
  await prompt.fill('First source change')
  await page.getByRole('button', { name: 'Apply prompt' }).click()
  await expect(page.getByRole('heading', { name: 'logged-result' })).toBeVisible()
  await prompt.fill('Second parameter change')
  await page.getByRole('button', { name: 'Apply prompt' }).click()
  await expect(page.getByLabel('Strength parameter')).toHaveValue('0.4')

  await page.getByRole('button', { name: 'Code', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Study source code' })).toBeVisible()
  await page.getByRole('button', { name: 'Log', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Study source code' })).not.toBeVisible()
  let log = page.getByRole('region', { name: 'Artwork change log' })
  await expect(log).toBeVisible()
  let entries = log.locator('.log-entry')
  await expect(entries).toHaveCount(2)
  await expect(entries.nth(0)).toContainText('Second parameter change')
  await expect(entries.nth(0)).toContainText('strength')
  await expect(entries.nth(0)).toContainText('0.8')
  await expect(entries.nth(0)).toContainText('0.4')
  await expect(entries.nth(1)).toContainText('First source change')
  await expect(entries.nth(1).locator('.log-diff')).toBeVisible()
  await expect(entries.nth(1)).toContainText('strength')
  await log.getByRole('button', { name: 'Close' }).click()
  await expect(log).not.toBeVisible()
})

test('rolls back generated source when a parameter instruction is invalid', async ({ page }) => {
  let generated = `import { defineArtwork, scene } from '@fieldnote/art'\nexport default defineArtwork({ id: 'should-rollback', parameters: {}, create() { return scene() } })`
  await page.route('http://localhost:8787/api/opencode/session', (route) => route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ sessionID: 'ses_rollback' }) }))
  await page.route('http://localhost:8787/api/opencode/prompt', (route) => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({
      sessionID: 'ses_rollback',
      messages: [{ type: 'assistant', content: [{ type: 'text', text: JSON.stringify({ source: generated, parameters: { missing: 1 } }) }] }],
    }),
  }))
  await page.goto('http://localhost:44100')
  let source = new URL(page.url()).searchParams.get('source')
  await page.getByLabel('Describe how to change the artwork').fill('Return invalid instructions')
  await page.getByRole('button', { name: 'Apply prompt' }).click()
  await expect(page.getByRole('alert')).toContainText('Unknown artwork parameter: missing')
  await expect(page.getByRole('heading', { name: 'Gaussian density' })).toBeVisible()
  expect(new URL(page.url()).searchParams.get('source')).toBe(source)
})

test('stops an active artwork prompt without losing its draft', async ({ page }) => {
  let aborted = false
  let promptStarted = false
  await page.route('http://localhost:8787/api/opencode/session', (route) => route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ sessionID: 'ses_stop' }) }))
  await page.route('http://localhost:8787/api/opencode/session/ses_stop/abort', (route) => {
    aborted = true
    return route.fulfill({ status: 202, contentType: 'application/json', body: JSON.stringify({ aborted: true, sessionID: 'ses_stop' }) })
  })
  await page.route('http://localhost:8787/api/opencode/prompt', async (route) => {
    promptStarted = true
    await new Promise((resolve) => setTimeout(resolve, 10_000))
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ messages: [] }) })
  })
  await page.goto('http://localhost:44100')
  let prompt = page.getByLabel('Describe how to change the artwork')
  await prompt.fill('Make this more geometric')
  await page.getByRole('button', { name: 'Apply prompt' }).click()
  await expect.poll(() => promptStarted).toBe(true)
  let stop = page.getByRole('button', { name: 'Stop prompting' })
  await expect(stop).toBeVisible()
  await expect(page.locator('.render-notice')).toContainText('Generating artwork…')
  await expect(page.locator('.artwork-frame')).toHaveClass(/processing/)
  await expect(prompt).toBeDisabled()
  await expect(page.locator('.artwork-prompt')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await stop.click()
  await expect(page.locator('.render-notice')).toContainText('Stopped.')
  await expect(prompt).toHaveValue('Make this more geometric')
  await expect(page.getByRole('button', { name: 'Apply prompt' })).toBeEnabled()
  await expect.poll(() => aborted).toBe(true)
  expect(await page.evaluate(() => sessionStorage.getItem('fieldnote-artwork-session'))).toContain('ses_stop')
})

test('derives a light or dark tinted interface from rendered artwork pixels', async ({ page }) => {
  let source = `
    import { defineArtwork, scene } from '@fieldnote/art'
    export default defineArtwork({
      id: 'sampled-theme',
      parameters: { dark: { type: 'boolean', label: 'Dark', description: '', group: 'Theme', default: true } },
      create({ parameters }) { return scene({ background: parameters.dark ? '#101828' : '#d8e8f8' }) }
    })
  `
  await page.goto(`http://localhost:44100/?source=${encodeURIComponent(encodeSource(source))}`)
  await page.waitForFunction(() => document.querySelector<HTMLElement>('section[aria-label="Artwork preview"]')?.dataset.ready === 'true')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  let darkSidebar = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--surface-sidebar'))
  expect(darkSidebar).toContain('oklch(28%')

  await page.getByLabel('Dark parameter').uncheck()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  let lightSidebar = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--surface-sidebar'))
  expect(lightSidebar).toContain('oklch(96%')
  expect(lightSidebar).not.toBe(darkSidebar)
})

test('edits OKLCH color parameters', async ({ page }) => {
  await page.goto('http://localhost:44100')
  await page.waitForFunction(() => document.querySelector<HTMLElement>('section[aria-label="Artwork preview"]')?.dataset.ready === 'true')
  await page.getByLabel('Open Ink color picker').click()
  let ink = page.getByLabel('Ink color', { exact: true })
  await ink.fill('oklch(60% 0.2 280)')
  await expect(ink).toHaveValue('oklch(60% 0.2 280)')
  await page.waitForFunction(() => document.querySelector<HTMLElement>('section[aria-label="Artwork preview"]')?.dataset.ready === 'true')
})

test('picks OKLCH colors visually and by channel', async ({ page }) => {
  await page.goto('http://localhost:44100')
  await page.waitForFunction(() => document.querySelector<HTMLElement>('section[aria-label="Artwork preview"]')?.dataset.ready === 'true')
  await page.getByLabel('Open Ink color picker').click()
  let picker = page.locator('.color-picker-popover').first()
  await expect(picker).toBeVisible()
  let gamutPath = await picker.locator('.oklch-gamut-edge').getAttribute('d')
  await picker.getByLabel('Hue').fill('280')
  await expect.poll(() => picker.locator('.oklch-gamut-edge').getAttribute('d')).not.toBe(gamutPath)
  await picker.getByLabel('OKLCH L').fill('60')
  await expect(picker.getByLabel('Ink color')).toHaveValue(/oklch\(60\.0% .* 280\.0\)/)
  await picker.getByLabel('OKLCH L').fill('95')
  await expect(picker.getByLabel('Ink color')).toHaveValue(/oklch\(95\.0%/)
  await picker.getByLabel('OKLCH C').fill('0.3')
  await expect(picker.getByLabel('Ink color')).toHaveValue(/oklch\(95\.0% 0\.300 280\.0\)/)
  await expect(picker).toContainText('Mapped to sRGB')
  await page.waitForFunction(() => document.querySelector<HTMLElement>('section[aria-label="Artwork preview"]')?.dataset.ready === 'true')
})

test('new seed changes artwork through the runtime seed', async ({ page }) => {
  let source = `
    import { art, defineArtwork, line, roundBrush } from '@fieldnote/art'
    export default defineArtwork({
      id: 'runtime-seed',
      parameters: {},
      create() {
        return art().construct(line()).brush(roundBrush({ spacing: 0.01, jitter: 0.08 })).build()
      }
    })
  `
  await page.goto(`http://localhost:44100/?source=${encodeURIComponent(encodeSource(source))}`)
  await page.waitForFunction(() => document.querySelector<HTMLElement>('section[aria-label="Artwork preview"]')?.dataset.ready === 'true')
  let before = await canvasDigest(page)
  await page.getByRole('button', { name: 'New seed', exact: true }).click()
  await page.waitForFunction(() => document.querySelector<HTMLElement>('section[aria-label="Artwork preview"]')?.dataset.ready === 'true')
  expect(await canvasDigest(page)).not.toBe(before)
})

test('edits study name in place and updates the URL', async ({ page }) => {
  await page.goto('http://localhost:44100')
  await page.waitForFunction(
    () => document.querySelector<HTMLElement>('section[aria-label="Artwork preview"]')?.dataset.ready === 'true',
  )
  await page.getByLabel('Study identity').click()
  await expect(page.getByLabel('Study name')).toHaveValue('Gaussian density')
  let source = new URL(page.url()).searchParams.get('source')
  await page.getByLabel('Study name').fill('Soft bars')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByLabel('Study identity')).toHaveText('Soft bars')
  await expect(page).toHaveTitle('Study: Soft bars')
  let url = new URL(page.url())
  expect(url.searchParams.has('number')).toBe(false)
  expect(url.searchParams.get('name')).toBe('Soft bars')
  expect(url.searchParams.get('source')).toBe(source)
})

test('cancels study identity editing with Escape', async ({ page }) => {
  await page.goto('http://localhost:44100')
  await page.getByLabel('Study identity').click()
  await page.getByLabel('Study name').fill('Discard me')
  await page.getByLabel('Study name').press('Escape')
  await expect(page.getByLabel('Study identity')).toHaveText('Gaussian density')
  expect(new URL(page.url()).searchParams.get('name')).toBe('Gaussian density')
})

test('opens the integrated highlighted code panel', async ({ page }) => {
  await page.goto('http://localhost:44100')
  await page.waitForFunction(
    () => document.querySelector<HTMLElement>('section[aria-label="Artwork preview"]')?.dataset.ready === 'true',
  )
  await page.getByRole('button', { name: 'Code', exact: true }).click()
  let codePanel = page.getByRole('region', { name: 'Study source code' })
  let artwork = page.getByRole('region', { name: 'Artwork preview' })
  let parameters = page.getByRole('complementary', { name: 'Study controls' })
  await expect(codePanel).toBeVisible()
  await page.waitForTimeout(250)
  await expect(artwork).toBeVisible()
  let codeBounds = await codePanel.boundingBox()
  let artBounds = await artwork.boundingBox()
  let parameterBounds = await parameters.boundingBox()
  expect(codeBounds!.x + codeBounds!.width).toBeLessThanOrEqual(artBounds!.x + 1)
  expect(artBounds!.x + artBounds!.width).toBeLessThanOrEqual(parameterBounds!.x + 1)
  let editor = page.locator('.cm-editor')
  await expect(editor).toBeVisible()
  await expect(editor.locator('.cm-line span').first()).toBeVisible()
  let lineCount = await editor.locator('.cm-content').innerText().then((text) => text.split('\n').length)
  expect(await editor.locator('.cm-lineNumbers .cm-gutterElement').count()).toBeGreaterThanOrEqual(lineCount)
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(codePanel).not.toBeVisible()
})

test('opens render debug metrics', async ({ page }) => {
  await page.goto('http://localhost:44100')
  await page.waitForFunction(
    () => document.querySelector<HTMLElement>('section[aria-label="Artwork preview"]')?.dataset.ready === 'true',
  )
  await page.getByRole('button', { name: 'Debug', exact: true }).click()
  let panel = page.getByRole('complementary', { name: 'Render debug' })
  await expect(panel).toBeVisible()
  await expect(panel).toContainText('WebGL render')
  await expect(panel).toContainText('Backing pixels')
  await expect(panel).toContainText('Device pixel ratio')
  await expect(panel.locator('dd').nth(2)).toContainText('ms')
  await panel.getByRole('button', { name: 'Close' }).click()
  await expect(panel).not.toBeVisible()
})

test('formats the draft and Run updates the compressed URL', async ({ page }) => {
  let source = `import {defineArtwork,scene} from '@fieldnote/art';export default defineArtwork({id:'format-me',parameters:{},create(){return scene()}})`
  await page.goto(`http://localhost:44100/?source=${encodeURIComponent(source)}&name=Format+me`)
  await page.getByRole('button', { name: 'Code', exact: true }).click()
  let before = new URL(page.url()).searchParams.get('source')
  await page.getByRole('button', { name: 'Format', exact: true }).click()
  await expect(page.getByText('Formatted draft · Run to apply', { exact: true })).toBeVisible()
  await expect(page.locator('.cm-editor .cm-content')).toContainText("import { defineArtwork, scene } from '@fieldnote/art'")
  let code = await page.locator('.cm-editor .cm-content').innerText()
  expect(code).toContain("import { defineArtwork, scene } from '@fieldnote/art'")
  expect(code).not.toContain(';')
  expect(new URL(page.url()).searchParams.get('source')).toBe(before)
  await page.getByRole('button', { name: 'Run', exact: true }).click()
  await expect(page.getByText('Running', { exact: true })).toBeVisible()
  let formattedSource = new URL(page.url()).searchParams.get('source')
  expect(formattedSource).not.toBe(before)
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  await page.getByRole('button', { name: 'Code', exact: true }).click()
  await expect(page.locator('.cm-editor .cm-content')).toContainText("import { defineArtwork, scene } from '@fieldnote/art'")
  expect(new URL(page.url()).searchParams.get('source')).toBe(formattedSource)
  await page.goBack()
  await expect.poll(() => new URL(page.url()).searchParams.get('source')).toBe(before)
  await expect(page.locator('.cm-editor .cm-content')).toContainText("import {defineArtwork,scene} from '@fieldnote/art'")
})

test('edits and runs source while invalid drafts preserve the current URL', async ({ page }) => {
  await page.goto('http://localhost:44100')
  await page.getByRole('button', { name: 'Code', exact: true }).click()
  let editor = page.locator('.cm-editor')
  let before = new URL(page.url()).searchParams.get('source')
  await editor.evaluate((element: HTMLElement & { fieldnoteView: { state: { doc: { length: number } }; dispatch(spec: unknown): void } }) => {
    element.fieldnoteView.dispatch({ changes: { from: 0, to: element.fieldnoteView.state.doc.length, insert: 'not valid javascript' } })
  })
  await page.getByRole('button', { name: 'Run', exact: true }).click()
  await expect(page.locator('.code-status')).toContainText('Preview failed:')
  expect(new URL(page.url()).searchParams.get('source')).toBe(before)
})

test('runs the editor draft with Command-Enter', async ({ page }) => {
  await page.goto('http://localhost:44100')
  await page.waitForFunction(
    () => document.querySelector<HTMLElement>('section[aria-label="Artwork preview"]')?.dataset.ready === 'true',
  )
  await page.getByRole('button', { name: 'Code', exact: true }).click()
  let editor = page.locator('.cm-editor')
  let before = new URL(page.url()).searchParams.get('source')
  await editor.evaluate((element: HTMLElement & { fieldnoteView: { state: { doc: { toString(): string } }; dispatch(spec: unknown): void } }) => {
    let source = element.fieldnoteView.state.doc.toString()
    let from = source.indexOf("name:'Gaussian density'")
    if (from < 0) from = source.indexOf("id:'gaussian-density'")
    let target = source.includes("name:'Gaussian density'") ? "name:'Gaussian density'" : "id:'gaussian-density'"
    element.fieldnoteView.dispatch({ changes: { from, to: from + target.length, insert: "id:'command-enter-test'" } })
  })
  await editor.locator('.cm-content').focus()
  let selectionBeforeRun = await editor.evaluate((element: HTMLElement & { fieldnoteView: { state: { selection: { main: { anchor: number; head: number } } } } }) => element.fieldnoteView.state.selection.main)
  await page.keyboard.press('Meta+Enter')
  await expect(page.locator('.code-status')).toHaveText('Running')
  await expect(editor).toHaveClass(/cm-focused/)
  await expect.poll(() => editor.evaluate((element: HTMLElement & { fieldnoteView: { state: { selection: { main: { anchor: number; head: number } } } } }) => element.fieldnoteView.state.selection.main)).toEqual(selectionBeforeRun)
  expect(new URL(page.url()).searchParams.get('source')).not.toBe(before)
})

test('shows a gutter copy action for selected source context', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'http://localhost:44100' })
  await page.goto('http://localhost:44100')
  await page.waitForFunction(
    () => document.querySelector<HTMLElement>('section[aria-label="Artwork preview"]')?.dataset.ready === 'true',
  )
  await page.getByRole('button', { name: 'Code', exact: true }).click()
  let editor = page.locator('.cm-editor')
  await editor.evaluate((element: HTMLElement & { fieldnoteView: { state: { doc: { toString(): string } }; dispatch(spec: unknown): void } }) => {
    let source = element.fieldnoteView.state.doc.toString()
    let from = source.indexOf('gaussian-density')
    element.fieldnoteView.dispatch({ selection: { anchor: from, head: from + 'gaussian-density'.length } })
  })
  let action = page.getByRole('button', { name: 'Copy selected context' })
  await expect(action).toBeVisible()
  await action.click()
  await expect(page.getByText('Copied context for lines', { exact: false })).toBeVisible()
  let copied = await page.evaluate(() => navigator.clipboard.readText())
  expect(copied).toContain('Fieldnote study: Gaussian density')
  expect(copied).toContain('gaussian-density')
  expect(copied).toContain('Selected lines:')
})

test('loads and renders an inline source query parameter', async ({ page }) => {
  let source = `
    import { art, defineArtwork, roundBrush, square } from '@fieldnote/art'
    export default defineArtwork({
      id: 'query-square',
      parameters: {},
      create({ seed }) {
        return art().paper('#d8c7a3').construct(square(0.3)).brush(roundBrush({ size: 0.004 })).build({ seed })
      }
    })
  `
  let encoded = encodeSource(source)
  await page.goto(`http://localhost:44100/?source=${encodeURIComponent(encoded)}`)
  await expect(page.getByRole('heading', { name: 'query-square' })).toBeVisible()
  await expect(page.getByText('URL source preview.')).toBeVisible()
  await page.getByRole('button', { name: 'Code', exact: true }).click()
  await expect(page.getByText("id: 'query-square'", { exact: false })).toBeVisible()
  let canvas = page.locator('section[aria-label="Artwork preview"] canvas')
  expect((await canvas.screenshot()).length).toBeGreaterThan(100)
})

test('canonicalizes raw source to a compressed source URL', async ({ page }) => {
  let source = `import { defineArtwork, scene } from '@fieldnote/art'; export default defineArtwork({ id:'raw-source', parameters:{}, create(){ return scene() } })`
  await page.goto(`http://localhost:44100/?source=${encodeURIComponent(source)}`)
  await expect(page.getByRole('heading', { name: 'raw-source' })).toBeVisible()
  let value = new URL(page.url()).searchParams.get('source')!
  expect(value.startsWith('d1.')).toBe(true)
  expect(value).not.toContain('defineArtwork')
})

test('preserves supplied study name while canonicalizing raw source', async ({ page }) => {
  let source = `import { defineArtwork, scene } from '@fieldnote/art'; export default defineArtwork({ id:'metadata', parameters:{}, create(){ return scene() } })`
  await page.goto(`http://localhost:44100/?source=${encodeURIComponent(source)}&name=${encodeURIComponent('Quiet squares')}`)
  await expect(page.getByLabel('Study identity')).toHaveText('Quiet squares')
  let url = new URL(page.url())
  expect(url.searchParams.get('name')).toBe('Quiet squares')
  expect(url.searchParams.get('source')?.startsWith('d1.')).toBe(true)
})

test('never fetches an HTTP-looking source query value', async ({ page }) => {
  let fetched = false
  await page.route('https://example.com/artwork.js', (route) => {
    fetched = true
    return route.fulfill({ body: 'export default {}' })
  })
  await page.goto(`http://localhost:44100/?source=${encodeURIComponent('https://example.com/artwork.js')}`)
  await page.waitForTimeout(500)
  expect(fetched).toBe(false)
  expect(new URL(page.url()).searchParams.get('source')?.startsWith('d1.')).toBe(true)
})

test('warns without terminating artwork that runs too long', async ({ page }) => {
  let source = `
    import { defineArtwork, scene } from '@fieldnote/art'
    while (true) {}
    export default defineArtwork({ id: 'blocked', parameters: {}, create() { return scene() } })
  `
  await page.goto(`http://localhost:44100/?source=${encodeURIComponent(encodeSource(source))}`)
  let status = page.getByRole('status')
  await expect(status).toContainText('taking longer than expected', { timeout: 4_000 })
  await expect(status).toContainText('still running after ten seconds', { timeout: 12_000 })
  await expect(page.getByRole('button', { name: 'Debug', exact: true })).toBeEnabled()
  await expect(page.getByRole('region', { name: 'Artwork preview' })).not.toHaveAttribute('data-ready', 'true')
})

test('coalesces newer parameter values while a render is active', async ({ page }) => {
  let source = `
    import { defineArtwork, scene } from '@fieldnote/art'
    export default defineArtwork({
      id: 'coalesce-render',
      parameters: { work: { type: 'integer', label: 'Work', description: '', group: 'Test', default: 0, minimum: 0, maximum: 3, step: 1 } },
      create({ parameters }) {
        if (parameters.work === 1) { const end = performance.now() + 150; while (performance.now() < end) {} }
        return scene({ background: parameters.work === 3 ? '#111111' : '#eee9de' })
      }
    })
  `
  await page.goto(`http://localhost:44100/?source=${encodeURIComponent(encodeSource(source))}`)
  let work = page.getByLabel('Work parameter')
  await expect(work).toBeVisible()
  await work.fill('1')
  await work.fill('2')
  await work.fill('3')
  await expect(page.getByRole('region', { name: 'Artwork preview' })).toHaveAttribute('data-ready', 'true', { timeout: 4_000 })
  await expect(work).toHaveValue('3')
})

test('starts previews at full device resolution and keeps full print export', async ({ browser }) => {
  let dimensions = []
  for (let deviceScaleFactor of [1, 2]) {
    let context = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
      deviceScaleFactor,
      acceptDownloads: true,
    })
    let page = await context.newPage()
    await page.goto('http://localhost:44100')
    await page.waitForFunction(
      () => document.querySelector<HTMLElement>('section[aria-label="Artwork preview"]')?.dataset.ready === 'true',
    )
    dimensions.push(await page.locator('section[aria-label="Artwork preview"] canvas').evaluate((element) => ({
      cssWidth: element.getBoundingClientRect().width,
      cssHeight: element.getBoundingClientRect().height,
      pixelWidth: (element as HTMLCanvasElement).width,
      pixelHeight: (element as HTMLCanvasElement).height,
      devicePixelRatio,
    })))

    if (deviceScaleFactor === 2) {
      let downloadPromise = page.waitForEvent('download')
      await page.locator('.bottom-actions').getByRole('button', { name: 'Export', exact: true }).click()
      let download = await downloadPromise
      let path = await download.path()
      let png = await readFile(path!)
      expect(png.readUInt32BE(16)).toBe(3300)
      expect(png.readUInt32BE(20)).toBe(5100)
    }
    await context.close()
  }

  expect(dimensions[1].cssWidth).toBeCloseTo(dimensions[0].cssWidth, 4)
  expect(dimensions[1].cssHeight).toBeCloseTo(dimensions[0].cssHeight, 4)
  expect(dimensions[0].pixelWidth).toBe(Math.round(dimensions[0].cssWidth))
  expect(dimensions[0].pixelHeight).toBe(Math.round(dimensions[0].cssHeight))
  expect(dimensions[1].pixelWidth).toBe(Math.round(dimensions[1].cssWidth * 2))
  expect(dimensions[1].pixelHeight).toBe(Math.round(dimensions[1].cssHeight * 2))
})

async function canvasDigest(page: import('@playwright/test').Page): Promise<string> {
  await page.waitForFunction(
    () => document.querySelector<HTMLElement>('section[aria-label="Artwork preview"]')?.dataset.ready === 'true',
  )
  return (await page.locator('section[aria-label="Artwork preview"] canvas').screenshot()).toString('base64')
}
