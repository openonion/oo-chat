import { readFile } from 'node:fs/promises'
import { test, expect } from './fixtures'

test('Agent sandboxes', async ({ page, shot }) => {
  let address = ''
  let state = ''
  let bytes: Buffer | null = null
  const file = 'result #1.bin'
  const data = Buffer.from([0, 255, 42])
  const box = () => ({ id: 'sandbox-demo', task_id: 'demo', state })
  await page.route('https://oo.openonion.ai/api/v1/auth**', async route => {
    if (route.request().method() === 'POST') {
      address = route.request().postDataJSON().public_key
      return route.fulfill({ json: { token: 'mock-session' } })
    }
    await route.fulfill({ json: { public_key: address } })
  })
  await page.route('https://oo.openonion.ai/api/v1/sandboxes**', async route => {
    const request = route.request()
    expect(request.headers().authorization).toBe('Bearer mock-session')
    const url = new URL(request.url())
    const path = url.pathname.slice('/api/v1/sandboxes'.length)
    const method = request.method()
    if (!path && method === 'GET') return route.fulfill({ json: state ? [box()] : [] })
    if (!path && method === 'POST') {
      state = 'started'
      return route.fulfill({ status: 201, json: box() })
    }
    if (path === '/sandbox-demo/entries') {
      const files = bytes ? [{ name: file, size: 3, is_dir: false }] : []
      return route.fulfill({ json: [{ name: 'reports', size: 0, is_dir: true }, ...files] })
    }
    if (path === '/sandbox-demo/exec' && method === 'POST') {
      expect(request.postDataJSON()).toEqual({ command: 'echo hello' })
      return route.fulfill({ json: { exit_code: 0, output: 'hello' } })
    }
    if (path === '/sandbox-demo/files') {
      expect(url.searchParams.get('path')).toBe('./' + file)
      if (method === 'GET') return route.fulfill({ body: bytes! })
      expect(method).toBe('PUT')
      bytes = request.postDataBuffer()
      expect(bytes).toEqual(data)
    } else if (path === '/sandbox-demo/stop' && method === 'POST') state = 'stopped'
    else if (path === '/sandbox-demo' && method === 'DELETE') state = ''
    else throw new Error('Unexpected request ' + path)
    await route.fulfill({ status: 204 })
  })

  await page.goto('/sandboxes')
  await page.getByText('New sandbox').click()
  await page.getByLabel('Command', { exact: true }).fill('echo hello')
  await page.getByRole('button', { name: 'Run', exact: true }).click()
  await expect(page.locator('pre')).toHaveText('hello')
  await expect(page.getByText('Exit 0')).toBeVisible()
  await page.getByLabel('Upload').setInputFiles({ name: file, mimeType: 'application/octet-stream', buffer: data })
  const download = page.waitForEvent('download')
  await page.getByText(file).click()
  expect(await readFile(await (await download).path())).toEqual(data)
  await shot('desktop')
  await page.setViewportSize({ width: 390, height: 844 })
  await shot('mobile')
  await page.getByText('reports').click()
  await page.getByText('Up', { exact: true }).click()
  page.on('dialog', dialog => dialog.accept())
  await page.getByText('Stop', { exact: true }).click()
  await expect(page.getByText('stopped')).toBeVisible()
  await expect(page.locator('pre')).toHaveCount(0)
  await page.getByText('Delete', { exact: true }).click()
  await expect(page.getByText(/Create a sandbox to run/)).toBeVisible()
  await page.route('**/api/v1/sandboxes', route => route.fulfill({ status: 503, json: {} }))
  await page.getByLabel('Refresh sandboxes').click()
  await expect(page.getByRole('alert')).toContainText('unavailable')
})
