import { test as base, expect, type Page } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

/** Where a UI review looks. One flat, stably-named folder beats digging through
 *  `test-results/<mangled-test-name>/`, and it survives a green run — which is the
 *  point: a passing suite cannot tell you a control turned white on white. */
export const SHOTS_DIR = process.env.E2E_SHOTS_DIR || 'e2e-screenshots'

/** `some test — does a thing` → `some-test-does-a-thing` */
export const slug = (title: string) =>
  title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80)

async function captureEvidence(page: Page) {
  // A modal opened by a click can be semantically ready before the browser has
  // committed its fixed-position compositing layer. Wait for two paint frames
  // so an evidence image cannot capture a transient partial layer.
  await page.evaluate(() => new Promise<void>(resolve => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
  }))
  // A full-page capture is useful for the conversation, but Playwright can
  // place a fixed full-screen modal relative to the underlying document when
  // that document has scrolled. Capture the viewport for Work Room instead so
  // the review image matches what the person actually sees.
  const fullPage = (
    await page.locator(':is([role="dialog"], [role="alertdialog"])[aria-modal="true"]').count()
  ) === 0
  return page.screenshot({ fullPage })
}

/**
 * Every passing test photographs itself, whether or not it remembers to.
 *
 * Screenshots used to be a call each spec made by hand, which meant a new spec
 * could ship without one and nobody would notice until a regression went
 * unseen. This fixture makes the shot structural: it fires after the test body
 * on the way out, so the folder always has one frame per successful test.
 *
 * `shot()` remains available for the states *inside* a test that are worth
 * keeping — a card before and after expanding, say.
 */
export const test = base.extend<{ shot: (name: string) => Promise<void> }>({
  shot: async ({ page }, use, info) => {
    const staged = new Map<string, Buffer>()
    await use(async (name: string) => {
      const path = `${SHOTS_DIR}/${slug(info.title)}--${name}.png`
      const body = await captureEvidence(page)
      staged.set(path, body)
      await info.attach(name, { body, contentType: 'image/png' })
    })
    // Failed navigation can only produce an about:blank frame. Preserve that
    // diagnostic in Playwright's test-results attachment, never overwrite the
    // stable folder a reviewer treats as successful UI evidence.
    if (info.status !== 'passed') return
    await Promise.all(Array.from(staged, async ([path, body]) => {
      await mkdir(dirname(path), { recursive: true })
      await writeFile(path, body)
    }))
  },

  page: async ({ page }, use, info) => {
    // Page-level API mocks run before the context guard. Never fall through to production.
    if (!process.env.E2E_BASE_URL || ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(process.env.E2E_BASE_URL).hostname)) {
      const local = (url: URL) => ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
      await page.context().route(url => !local(url), route => route.abort('blockedbyclient'))
      await page.context().routeWebSocket(url => !local(url), socket => socket.close())
    }
    await use(page)

    // A failed test already has Playwright's failure screenshot/trace. Do not
    // replace a passing evidence frame with a blank page from failed cleanup.
    if (info.status !== 'passed' || page.isClosed()) return
    const path = `${SHOTS_DIR}/${slug(info.title)}.png`
    const body = await captureEvidence(page)
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, body)
    await info.attach('final', { body, contentType: 'image/png' })
  },
})

export { expect }

/** Open the one canonical OIP mode control. */
export async function openModeMenu(page: import('@playwright/test').Page) {
  const trigger = page.getByRole('button', { name: /^Mode:/ })
  await expect(trigger).toBeVisible({ timeout: 90_000 })
  await trigger.click()
  const menu = page.getByRole('menu', { name: 'Agent mode' })
  await expect(menu).toBeVisible()
  return menu
}

export async function selectMode(
  page: import('@playwright/test').Page,
  label: 'Read only' | 'Auto' | 'Full access',
) {
  const menu = await openModeMenu(page)
  await menu.getByRole('menuitemradio', { name: label, exact: true }).click()
}

/** The conversation pane — what is actually in front of the reader.
 *
 *  Reach for this instead of `page.getByText(...)`. The sidebar renders the same
 *  words as the pane (an agent's name, a session title, "offline"), and when the
 *  drawer is closed those copies are still in the DOM at `visibility: hidden`,
 *  off-screen. An unscoped locator finds them first, and the failure it produces
 *  is "expected visible, received hidden" — which reads exactly like the feature
 *  being broken.
 *
 *  That has now cost five tests across this suite, and once cost a working fix
 *  being reported as not working. */
export function pane(page: import('@playwright/test').Page) {
  return page.locator('main')
}

/** Send the first message from the agent page (or any page with a composer).
 *
 *  The agent page used to carry an "Or ask: What can you do?" button that most
 *  specs clicked to start a conversation. v12 removed it: the composer is the
 *  page's one focus, so the specs start a conversation the way a reader does. */
export async function ask(page: Page, text = 'What can you do?') {
  const box = page.getByPlaceholder(/send a message/i).last()
  await expect(box).toBeEditable({ timeout: 30_000 })
  await box.fill(text)
  await box.press('Enter')
}
