/** @vitest-environment jsdom */

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const wikiRead = vi.fn<() => Promise<string>>()
vi.mock('@connectonion/react', () => ({
  useAgentForHuman: () => ({ wikiRead, ui: [] }),
}))

import { MemoryRouter } from 'react-router'
import { RemReader } from './rem-view'
import { classifyRemError } from './rem-state'

const PREPARING = new Error('REM is preparing your remote snapshot. Try again shortly.')

beforeAll(() => {
  ;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

let container: HTMLDivElement | null = null
let root: ReturnType<typeof createRoot> | null = null
beforeEach(() => {
  vi.useFakeTimers()
  wikiRead.mockReset()
})
afterEach(() => {
  if (root) act(() => root!.unmount())
  container?.remove()
  root = null
  container = null
  vi.useRealTimers()
})

async function render() {
  container = document.body.appendChild(document.createElement('div'))
  root = createRoot(container)
  await act(async () => root!.render(<MemoryRouter><RemReader address="0xabc" browserAddress="0xme" /></MemoryRouter>))
}

const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
const text = () => container!.textContent ?? ''

describe('classifyRemError', () => {
  it('recognises the Host building its remote snapshot as preparing', () => {
    expect(classifyRemError(PREPARING)).toEqual({ kind: 'preparing' })
  })
})

describe('RemReader while the Host prepares the snapshot', () => {
  it('shows a calm waiting line and reads again every 5 s', async () => {
    wikiRead.mockRejectedValue(PREPARING)
    await render()
    expect(text()).toContain('Preparing your notebook on the Host… it opens by itself.')
    expect(text()).not.toContain('could not be opened')
    expect(wikiRead).toHaveBeenCalledTimes(1)
    await advance(5_000)
    expect(wikiRead).toHaveBeenCalledTimes(2)
  })

  it('opens the notebook once the Host has it ready', async () => {
    wikiRead.mockRejectedValueOnce(PREPARING).mockResolvedValueOnce('<p>notebook</p>')
    await render()
    await advance(5_000)
    expect(container!.querySelector('iframe[title="Private co rem"]')).not.toBeNull()
  })

  it('gives up after about 3 minutes with an honest card and stops retrying', async () => {
    wikiRead.mockRejectedValue(PREPARING)
    await render()
    await advance(185_000)
    expect(text()).toContain('Notebook still preparing')
    expect(text()).toContain('Try again in a minute.')
    expect(text()).not.toContain('co ai')
    const calls = wikiRead.mock.calls.length
    await advance(30_000)
    expect(wikiRead).toHaveBeenCalledTimes(calls)
  })

  it('stops retrying when unmounted', async () => {
    wikiRead.mockRejectedValue(PREPARING)
    await render()
    act(() => root!.unmount())
    root = null
    await advance(30_000)
    expect(wikiRead).toHaveBeenCalledTimes(1)
  })
})
