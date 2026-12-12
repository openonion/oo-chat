/**
 * @purpose The full-page private co rem (connectonion#1637): read the owner's
 *   notebook from their Host over a signed OIP `WIKI_READ` and render it alone,
 *   with no sidebar, chat or Control Center around it.
 * @llm-note
 *   Order of checks, each with its own message and next step, because a blank or
 *   eternally "Opening…" page is what `co rem open` produced before (#1828):
 *   1. relay directory says the Host is not connected → offline (no socket opened);
 *   2. the Host gates this browser (CONNECT refused, ONBOARD_REQUIRED, or WIKI_RESULT
 *      refusing a non-admin) → denied, naming this browser and the two ways in:
 *      `co rem open --live --pair` (a one-time code in the link's fragment, which this
 *      page sends in a signed ONBOARD_SUBMIT, connectonion#3699) or `co trust admin add`;
 *   3. WIKI_RESULT errors → unavailable / too large / outdated Host;
 *   4. nothing at all within READ_DEADLINE_MS → "did not answer", with retry;
 *   5. the Host answers "preparing" (it is building the snapshot, #3573) → a
 *      calm waiting line and a new read every PREPARING_RETRY_MS, for up to
 *      PREPARING_GIVE_UP_MS, then a "still preparing" card with retry.
 *   No state before `ready` ever renders notebook content.
 *
 *   One session id per browser and agent, kept in localStorage, not a new UUID
 *   per visit: the SDK persists every session it opens and keeps only the 20
 *   most recent, so a fresh id on each co rem visit would push real chats out.
 */
'use client'

import { useEffect, useMemo, useRef, useState, type MutableRefObject, type RefObject } from 'react'
import Link from 'next/link'
import { HiOutlineBookOpen, HiOutlineExclamationCircle, HiOutlineLockClosed, HiOutlineStatusOffline } from 'react-icons/hi'
import { useAgentForHuman } from '@connectonion/react'
import { buildRemSrcDoc, REM_SANDBOX } from './build-rem-srcdoc'
import { createFrameWatch, PING_MESSAGE, READY_MESSAGE, READY_WAIT_MS } from './frame-watch'
import { classifyRemError, type RemProblem } from './rem-state'

/** A Host renders the notebook on request; a large one takes a few seconds. */
const READ_DEADLINE_MS = 25_000
/** While the Host answers "preparing" (#3573), ask again this often, for this long. */
const PREPARING_RETRY_MS = 5_000
const PREPARING_GIVE_UP_MS = 180_000
const DID_NOT_ANSWER = 'The Host did not answer.'

export function remSessionId(address: string): string {
  // Reuse the existing session so the rename does not displace real chats.
  const key = `oo-chat:wiki-session:${address}`
  try {
    const existing = localStorage.getItem(key)
    if (existing) return existing
    const created = `wiki-${crypto.randomUUID()}`
    localStorage.setItem(key, created)
    return created
  } catch {
    return `wiki-${crypto.randomUUID()}`
  }
}

type ReadState = { kind: 'loading' } | { kind: 'waiting' } | { kind: 'ready'; html: string } | RemProblem

interface RemReaderProps {
  address: string
  browserAddress: string
}

/** The one-time code `co rem open --live --pair` put in the link, if any (connectonion#3699). */
export function pairCodeFrom(hash: string): string | null {
  return new URLSearchParams(hash.replace(/^#/, '')).get('pair') || null
}

/** The address without the code: it is spent once used, and must not sit in history or a bookmark. */
function forgetPairCode() {
  const params = new URLSearchParams(window.location.hash.replace(/^#/, ''))
  if (!params.has('pair')) return
  params.delete('pair')
  const rest = params.toString()
  window.history.replaceState(null, '', window.location.pathname + window.location.search + (rest ? `#${rest}` : ''))
}

/** Mounted only once the Host is known to be online and this browser has a key. */
export function RemReader({ address, browserAddress }: RemReaderProps) {
  // Client-only: this component mounts after the browser identity has loaded.
  const sessionId = useMemo(() => remSessionId(address), [address])
  const { wikiRead, wikiQuery, ui, signOnboard, sendMessage, error, status } = useAgentForHuman(address, sessionId)
  const [state, setState] = useState<ReadState>({ kind: 'loading' })
  const [pairCode] = useState(() => pairCodeFrom(window.location.hash))
  const pairSent = useRef(false)
  // The error the session already held when the code went out: only a newer one is the Host's answer to it.
  const [sentOver, setSentOver] = useState<{ error: Error | null } | null>(null)
  const gate = ui.find(item => item.type === 'onboard_required') as { methods?: string[] } | undefined
  const gated = !!gate
  const asksForPair = !!gate?.methods?.includes('pair')

  useEffect(() => {
    forgetPairCode()
    // A pairing link pasted into a tab already showing this page changes only the fragment;
    // start over so the new code is read and sent (connectonion#3699).
    const onHash = () => { if (pairCodeFrom(window.location.hash)) window.location.reload() }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  // The Host refused this browser and asked for the owner's code: send the one in the link, once.
  useEffect(() => {
    // Only on a live connection the gate is holding: a restored session can carry an old gate item
    // from before a reload, and a code sent before the socket is up is lost.
    if (!asksForPair || !pairCode || pairSent.current || status !== 'waiting') return
    pairSent.current = true
    const before = error
    void signOnboard({ inviteCode: pairCode }).then(message => {
      sendMessage(message)
      setSentOver({ error: before })
    })
  }, [asksForPair, pairCode, signOnboard, sendMessage, error, status])

  useEffect(() => {
    let active = true
    let deadline: ReturnType<typeof setTimeout> | undefined
    let retry: ReturnType<typeof setTimeout> | undefined
    const startedAt = Date.now()
    const read = () => {
      deadline = setTimeout(() => {
        if (active) setState(s => (s.kind === 'loading' || s.kind === 'waiting' ? { kind: 'failed', message: DID_NOT_ANSWER } : s))
      }, READ_DEADLINE_MS)
      wikiRead().then(
        html => { if (active) setState({ kind: 'ready', html }) },
        cause => {
          if (!active) return
          const problem = classifyRemError(cause)
          // The Host builds the snapshot in the background and answers
          // "preparing" until it is done; ask again instead of failing.
          if (problem.kind === 'preparing' && Date.now() - startedAt < PREPARING_GIVE_UP_MS) {
            setState({ kind: 'waiting' })
            retry = setTimeout(read, PREPARING_RETRY_MS)
          } else {
            setState(problem)
          }
        },
      ).finally(() => clearTimeout(deadline))
    }
    read()
    return () => { active = false; clearTimeout(deadline); clearTimeout(retry) }
  }, [wikiRead])

  if (state.kind === 'ready') return <RemFrame html={state.html} ask={wikiQuery} address={address} />
  // The Host refused the code this page sent (a real Host says "Invalid invite code").
  const codeRefused = state.kind === 'failed' && /invalid invite code|invite_code or payment required/i.test(state.message)
  const answeredNo = !!sentOver && !!error && error !== sentOver.error
  if (pairCode && (codeRefused || (asksForPair && answeredNo))) return <RemNotice problem={{ kind: 'pair-spent' }} />
  // A Host waiting for this browser to be allowed has not failed to answer: the read deadline must not
  // turn "not allowed" into "did not answer" while the page waits.
  const timedOut = state.kind === 'failed' && state.message === DID_NOT_ANSWER
  if (gated && (state.kind === 'loading' || timedOut)) {
    if (asksForPair && pairCode) return <RemLoading label="Allowing this browser…" />
    return <RemNotice problem={{ kind: 'denied' }} browserAddress={browserAddress} />
  }
  if (state.kind === 'loading') return <RemLoading label="Opening co rem…" />
  if (state.kind === 'waiting') return <RemLoading label="Preparing your notebook on the Host… it opens by itself." />
  return <RemNotice problem={state} browserAddress={browserAddress} />
}

/** What the reader frame asks and is answered (connectonion#3699). It boots without page bodies and
 *  asks for each page as it opens; it has no network of its own, so O Chat carries the question to
 *  the Host over the owner's signed session and posts the answer back to that frame only. */
type RemAsk = { type: 'oo-rem-query'; id: string; params: Record<string, unknown> }
const isRemAsk = (data: unknown): data is RemAsk =>
  typeof data === 'object' && data !== null && (data as RemAsk).type === 'oo-rem-query'
  && typeof (data as RemAsk).id === 'string' && typeof (data as RemAsk).params === 'object'

/** A Bot's chat on the remote link (connectonion#3726 D8). A Bot is the Host session `bot-<slug>`; the reader frame
 *  shows it inside co rem, and O Chat holds it with the same chat hook its own chat page uses, so sending and
 *  receiving are exactly O Chat's. The frame asks to follow one Bot and hands over what the owner types. */
type BotFollow = { type: 'oo-rem-bot'; bot: string }
type BotSay = { type: 'oo-rem-bot-say'; bot: string; text: string }
const BOT_PATH = /^bots\/[a-z0-9][a-z0-9-]{0,63}$/
const isBotFollow = (data: unknown): data is BotFollow =>
  typeof data === 'object' && data !== null && (data as BotFollow).type === 'oo-rem-bot'
  && typeof (data as BotFollow).bot === 'string' && BOT_PATH.test((data as BotFollow).bot)
const isBotSay = (data: unknown): data is BotSay =>
  typeof data === 'object' && data !== null && (data as BotSay).type === 'oo-rem-bot-say'
  && typeof (data as BotSay).bot === 'string' && BOT_PATH.test((data as BotSay).bot)
  && typeof (data as BotSay).text === 'string' && (data as BotSay).text.trim() !== ''

/** The chat items the frame draws: the owner's words and the Bot's replies, in order, and whether it is working. */
export function botView(ui: ReadonlyArray<{ type: string; content?: string }>, status: string) {
  const messages = ui.flatMap(item => (item.type === 'user' || item.type === 'agent') && item.content?.trim()
    ? [{ role: item.type === 'user' ? 'user' : 'assistant', text: item.content }] : [])
  return { messages, running: status !== 'idle', steps: [] as unknown[] }
}

function BotBridge({ address, bot, frame, sayRef }: {
  address: string; bot: string; frame: RefObject<HTMLIFrameElement | null>
  sayRef: MutableRefObject<((text: string) => void) | null>
}) {
  const { ui, status, input } = useAgentForHuman(address, 'bot-' + bot.slice('bots/'.length))
  useEffect(() => {
    frame.current?.contentWindow?.postMessage({ type: 'oo-rem-bot-view', bot, ...botView(ui, status) }, '*')
  }, [ui, status, bot, frame])
  useEffect(() => {
    sayRef.current = text => input(text)
    return () => { sayRef.current = null }
  }, [sayRef, input])
  return null
}

function RemFrame({ html, ask, address }: { html: string; ask: (params: Record<string, unknown>) => Promise<unknown>; address: string }) {
  const srcDoc = useMemo(() => buildRemSrcDoc(html, window.location.hash), [html])
  // The reader is one page with fragment navigation. A load that is not the
  // reader saying it is ready means something replaced it (a meta refresh, a
  // script setting location) with a document outside our CSP; show that
  // instead of it. Counting loads called the frame's own about:blank load a
  // navigation (frame-watch.ts).
  const frame = useRef<HTMLIFrameElement>(null)
  const watch = useMemo(() => createFrameWatch(), [])
  const [navigatedAway, setNavigatedAway] = useState(false)
  const [bot, setBot] = useState<string | null>(null)
  const sayRef = useRef<((text: string) => void) | null>(null)
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const source = frame.current?.contentWindow
      if (!source || event.source !== source) return
      if (event.data === READY_MESSAGE) watch.ready(Date.now())
      if (isBotFollow(event.data)) { setBot(event.data.bot); return }
      if (isBotSay(event.data)) { if (event.data.bot === bot) sayRef.current?.(event.data.text.trim()); return }
      if (!isRemAsk(event.data)) return
      const { id, params } = event.data
      ask(params).then(
        result => source.postMessage({ type: 'oo-rem-result', id, ok: true, result }, '*'),
        cause => source.postMessage({ type: 'oo-rem-result', id, ok: false,
          error: cause instanceof Error ? cause.message : String(cause) }, '*'),
      )
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [watch, ask, bot])
  if (navigatedAway) {
    return (
      <RemCard icon="alert" title="co rem tried to leave this page">
        <p>It was blocked. co rem is a single page and does not navigate away. Reload to open it again.</p>
        <RetryButton />
      </RemCard>
    )
  }
  return (
    <>
    {bot && <BotBridge key={bot} address={address} bot={bot} frame={frame} sayRef={sayRef} />}
    <iframe
      title="Private co rem"
      sandbox={REM_SANDBOX}
      allow="clipboard-write"
      referrerPolicy="no-referrer"
      srcDoc={srcDoc}
      ref={frame}
      onLoad={() => {
        const loadAt = Date.now()
        frame.current?.contentWindow?.postMessage(PING_MESSAGE, '*')
        setTimeout(() => { if (watch.leftAfter(loadAt)) setNavigatedAway(true) }, READY_WAIT_MS)
      }}
      className="block h-dvh w-full border-0 bg-white"
    />
    </>
  )
}

export function RemLoading({ label }: { label: string }) {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-neutral-50 px-6 text-center" role="status" aria-live="polite">
      <p className="text-sm text-neutral-600">{label}</p>
    </div>
  )
}

export function RemNotice({ problem, browserAddress }: { problem: RemProblem; browserAddress?: string }) {
  switch (problem.kind) {
    case 'offline':
      return (
        <RemCard icon="offline" title="Host offline">
          <p>
            co rem is read live from the computer that runs this agent, and that Host is not
            connected right now. Nothing from the notebook is stored here.
          </p>
          <NextStep>
            On that computer, start the Host with <Cmd>co ai</Cmd>, then retry. To read the notebook
            without the Host, run <Cmd>co rem open</Cmd> there.
          </NextStep>
          <RetryButton />
        </RemCard>
      )
    case 'denied':
      return (
        <RemCard icon="lock" title="This browser is not allowed on this Host">
          <p>
            This co rem is private to the owner of the Host, and the Host does not know this browser
            yet. No notebook content was sent.
          </p>
          <NextStep>
            If this is your agent, run this on the Host computer and open the link it prints here, or
            scan its QR code:
            <Cmd block>co rem open --live --pair</Cmd>
          </NextStep>
          {browserAddress && (
            <p>
              Or allow this browser by hand on the Host computer, then retry:
              <Cmd block>co trust admin add {browserAddress}</Cmd>
            </p>
          )}
          <RetryButton />
        </RemCard>
      )
    case 'pair-spent':
      return (
        <RemCard icon="lock" title="This pairing link has expired or was used">
          <p>A pairing link works once, for 10 minutes. This browser was not allowed and no notebook content was sent.</p>
          <NextStep>
            On the Host computer, make a new one and open it here:
            <Cmd block>co rem open --live --pair</Cmd>
          </NextStep>
        </RemCard>
      )
    case 'unavailable':
      return (
        <RemCard icon="book" title="No co rem notebook on this Host">
          <p>The Host is online but has no notebook to show.</p>
          <NextStep>
            On the Host computer, build it with <Cmd>co rem init</Cmd>, then retry.
          </NextStep>
          <RetryButton />
        </RemCard>
      )
    case 'preparing':
      return (
        <RemCard icon="book" title="Notebook still preparing">
          <p>The Host is online and still preparing the notebook. Try again in a minute.</p>
          <RetryButton />
        </RemCard>
      )
    case 'too-large':
      return (
        <RemCard icon="alert" title="co rem too large to open here">
          <p>The notebook&apos;s first screen is bigger than the 64 MiB a Host sends to the browser.</p>
          <NextStep>On the Host computer, open it with <Cmd>co rem open</Cmd>.</NextStep>
        </RemCard>
      )
    case 'outdated':
      return (
        <RemCard icon="alert" title="This Host cannot serve co rem yet">
          <p>The Host&apos;s ConnectOnion version predates the private co rem.</p>
          <NextStep>
            On the Host computer, upgrade with <Cmd>pip install -U connectonion</Cmd> and restart{' '}
            <Cmd>co ai</Cmd>, then retry.
          </NextStep>
          <RetryButton />
        </RemCard>
      )
    case 'failed':
      return (
        <RemCard icon="alert" title="co rem could not be opened">
          <p>{problem.message}</p>
          <NextStep>
            {/forbidden/i.test(problem.message)
              ? <>The Host refused this browser. Only the Host&apos;s owner can change that.</>
              : <>Check that <Cmd>co ai</Cmd> is still running on the Host computer, then retry.</>}
          </NextStep>
          <RetryButton />
        </RemCard>
      )
  }
}

const ICONS = {
  offline: HiOutlineStatusOffline,
  lock: HiOutlineLockClosed,
  book: HiOutlineBookOpen,
  alert: HiOutlineExclamationCircle,
}

function RemCard({ icon, title, children }: { icon: keyof typeof ICONS; title: string; children: React.ReactNode }) {
  const Icon = ICONS[icon]
  return (
    <main className="flex min-h-dvh items-center justify-center bg-neutral-50 px-4 py-10">
      <section role="alert" className="w-full max-w-md rounded-2xl border border-neutral-200 bg-white p-6 shadow-sm sm:p-8">
        <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">Private co rem</p>
        <div className="mt-3 flex items-center gap-2">
          <Icon aria-hidden="true" className="h-6 w-6 shrink-0 text-neutral-500" />
          <h1 className="font-serif text-2xl font-semibold text-neutral-900">{title}</h1>
        </div>
        <div className="mt-3 space-y-3 text-sm leading-relaxed text-neutral-700">{children}</div>
        <Link href="/" className="mt-6 inline-block text-sm text-neutral-600 underline underline-offset-2 hover:text-neutral-900">
          Go to your agents
        </Link>
      </section>
    </main>
  )
}

function NextStep({ children }: { children: React.ReactNode }) {
  return <p><span className="font-semibold text-neutral-900">Next: </span>{children}</p>
}

function Cmd({ children, block }: { children: React.ReactNode; block?: boolean }) {
  return block
    ? <code className="mt-2 block break-all rounded-lg bg-neutral-100 px-3 py-2 font-mono text-xs text-neutral-900">{children}</code>
    : <code className="whitespace-nowrap rounded bg-neutral-100 px-1.5 py-0.5 font-mono text-[0.85em] text-neutral-900">{children}</code>
}

function RetryButton() {
  return (
    <button
      type="button"
      onClick={() => window.location.reload()}
      className="mt-2 inline-flex min-h-11 items-center rounded-lg bg-neutral-900 px-5 text-sm font-semibold text-white hover:bg-neutral-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900"
    >
      Retry
    </button>
  )
}
