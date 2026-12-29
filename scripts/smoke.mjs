// Quick headless smoke test against a running server.
// Usage: BASE_URL=http://127.0.0.1:4140 OUT_DIR=.smoke npm run smoke
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'

const base = process.env.BASE_URL || 'http://127.0.0.1:4140'
const out = process.env.OUT_DIR || '.smoke'
mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/local/bin/google-chrome' })
const errors = []

async function page(opts) {
  const ctx = await browser.newContext(opts)
  const p = await ctx.newPage()
  p.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  p.on('pageerror', (e) => errors.push(e.message))
  return p
}

for (const [name, opts] of [
  ['desktop', { viewport: { width: 1280, height: 800 } }],
  ['mobile', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }],
  ['landscape', { viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }],
]) {
  const p = await page(opts)
  await p.goto(base)
  await p.getByTestId('title').waitFor()
  await p.screenshot({ path: `${out}/${name}-title.png` })
  await p.getByText('vs CPU').click()
  await p.getByText('Weapon Shop Draft').click()
  await p.getByTestId('draft').waitFor()
  await p.getByTestId('draft-weapon').first().click()
  if (opts.hasTouch) await p.getByTestId('pick-weapon').click()
  await p.waitForTimeout(600)
  await p.screenshot({ path: `${out}/${name}-draft.png` })
  await p.getByRole('button', { name: 'Quick Start' }).click()
  await p.getByTestId('battle').waitFor()
  await p.waitForTimeout(400)
  await p.screenshot({ path: `${out}/${name}-battle.png` })
  await p.getByTestId('fire').click()
  await p.waitForTimeout(700)
  await p.screenshot({ path: `${out}/${name}-fire.png` })
  await p.waitForFunction(() => document.querySelector('[data-testid=turn]')?.textContent?.includes('CPU'), null, { timeout: 30000 })
  await p.context().close()
}

// Online room round trip.
const a = await page({ viewport: { width: 1100, height: 700 } })
const b = await page({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
await a.goto(base)
await a.getByText('Online Match').click()
await a.getByText('Create Room').click()
const code = await a.getByTestId('room-code').textContent()
await b.goto(`${base}/?room=${code}`)
await a.getByText('Start Weapon Shop').click()
await a.getByTestId('draft-weapon').first().click()
await b.getByRole('button', { name: 'Quick Start' }).click()
await a.getByTestId('battle').waitFor()
await b.getByTestId('battle').waitFor()
await a.getByTestId('fire').click()
await b.waitForFunction(() => !document.querySelector('[data-testid=fire]')?.disabled, null, { timeout: 30000 })
await b.reload()
await b.getByTestId('battle').waitFor()
await b.waitForFunction(() => !document.querySelector('[data-testid=fire]')?.disabled)

await browser.close()
if (errors.length) {
  console.error(errors.join('\n'))
  process.exit(1)
}
console.log(`Smoke test passed. Screenshots in ${out}`)
