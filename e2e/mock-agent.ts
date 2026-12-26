/**
 * A scripted agent that speaks the real relay protocol, served inside the browser.
 *
 * Why not point the tests at a live agent: a hosted agent going down would turn
 * every pull request red for a reason that has nothing to do with the change, and
 * the states worth screenshotting — an approval prompt, a blocked run, an error —
 * are exactly the ones a healthy agent rarely produces on demand.
 *
 * The frames below are the ones `@connectonion/react`'s RemoteAgent actually handles
 * (see connectonion-react src/connect/remote-agent.ts): CONNECT/INPUT inbound,
 * CONNECTED, AGENT_PROFILE, the streamed chat-item events, and OUTPUT/ERROR. The
 * SDK still opens a real WebSocket and runs its real parser — only the far end is
 * ours — so a protocol change breaks these tests, which is the point.
 */

import { readFileSync } from 'node:fs'
import type { Page, WebSocketRoute } from '@playwright/test'

/** Where the host says to send an onboard payment. */
export const PAYEE_ADDRESS =
  '0xpay5e11d0c4f1b8d3a6c5e9f2b1a4d7c8e0f3a6b9c2d5e8f1a4b7c0d3e6f9a1b2'

export const AGENT_ADDRESS =
  '0xe2e7e57a9e0c4f1b8d3a6c5e9f2b1a4d7c8e0f3a6b9c2d5e8f1a4b7c0d3e6f9a'

export type Scenario = 'density-next-task' | 'density-follow-up' | 'density-stream' | 'density-review' | 'reply' | 'claude-station' | 'cache-usage' | 'tools' | 'coding-agent' | 'coding-agent-permissions' | 'coding-agent-claude' | 'coding-agent-claude-completed' | 'coding-agent-completed' | 'coding-agent-failed' | 'coding-agent-long-approval' | 'coding-agent-stale-approval' | 'coding-agent-stop-ack-no-terminal' | 'coding-agent-stop-no-ack' | 'coding-agent-stop-delayed-ack' | 'coding-agent-stop-fresh-state' | 'coding-agent-stop-rejected' | 'approval' | 'error' | 'error-once' | 'offline' | 'control-center' | 'control-center-starter' | 'control-center-both-frames' | 'control-center-new-frame' | 'control-center-approval' | 'busy' | 'long-reply' | 'stream-reply' | 'drop' | 'gate-midway' | 'balance-drains' | 'control-center-drains' | 'control-center-error' | 'control-center-drop' | 'onboard-payment' | 'onboard-success' | 'owner-link' | 'owner-link-guest' | 'pr-evidence' | 'ask-user' | 'stale-approval' | 'stale-ask-user' | 'todo-list' | 'mode-delay' | 'mode-reject' | 'mode-disconnect' | 'cancel' | 'wiki' | 'wiki-denied' | 'wiki-unavailable' | 'wiki-navigates' | 'wiki-preparing' | 'wiki-preparing-forever' | 'wiki-refused' | 'wiki-pair' | 'wiki-query'

  | 'control-center-link'

/** What /info and the AGENT_PROFILE frame agree on. Also what the landing page renders. */
export const PROFILE = {
  address: AGENT_ADDRESS,
  name: 'Scriptbot',
  model: 'co/gemini-2.5-pro',
  trust: 'careful',
  version: '1.5.10',
  online: true,
  balance_usd: 4.2,
  tools: ['bash', 'read_file', 'write_file', 'browser', 'send_email', 'search'],
  skills: [
    { name: 'deploy', description: 'Ship the current branch to production' },
    { name: 'summarise', description: 'Summarise a document you paste in' },
  ],
}

/** Deliberately plain: this is the agent's own page, rendered in a sandboxed
 *  iframe, and the test cares about the pane it lives in rather than its content. */
/** The frame older Hosts send the Control Center in. connectonion#3336 renames
 *  it CONTROL_CENTER_SNAPSHOT and, for one preview cycle, sends both. */
const SNAPSHOT_FRAME = 'DASHBOARD_SNAPSHOT'
const RENAMED_SNAPSHOT_FRAME = 'CONTROL_CENTER_SNAPSHOT'

export const CONTROL_CENTER_HTML =
  '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">' +
  '<h1 style="font:600 18px system-ui;padding:16px">Deploy board</h1>' +
  '<p style="font:14px system-ui;padding:0 16px">Last ship: 4 minutes ago.</p>'

export const TRANSACTION_LINK = 'https://example.test/transactions?url=%2Forders%2Fsessions%3Fref%3DDEMO-100'
const CONTROL_CENTER_WITH_LINK = CONTROL_CENTER_HTML +
  `<p><a href="${TRANSACTION_LINK}" target="_blank" data-ochat-open-link>Open in Sage</a></p>` +
  '<p><a href="javascript:void(0)" data-ochat-open-link>Invalid link</a></p>'

export const UPDATED_CONTROL_CENTER_HTML =
  '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">' +
  '<main style="font:14px system-ui;padding:16px">' +
  '<h1 style="font-size:18px">Release Control Center</h1>' +
  '<p role="status">Release 1.7 verified</p>' +
  '<p>Invite accepted · prompt completed · execution modes acknowledged</p>' +
  '</main>'

/** A Control Center the way a hosted agent ships one: connectonion's starter page
 *  with an Admin card. Invented names and addresses only. Used for screenshots,
 *  where the plain board above would say nothing about how the page looks. */
export const STARTER_CONTROL_CENTER_HTML = readFileSync('e2e/control-center-fixture.html', 'utf8')

/** A synthetic notebook rendered by connectonion's real reader template
 *  (connectonion/rem/reader.py `render`), as a Host's WIKI_RESULT carries it.
 *  Invented names only; no path from the machine that rendered it. */
export const WIKI_HTML = readFileSync('e2e/rem-fixture.html', 'utf8')

/** What a Host on connectonion main answers to a signed WIKI_READ
 *  (network/host/ws_router/rem.py). */
/** A reader that boots without its page and asks the Host for it, as connectonion 1.9.8a13+ does. */
const QUERYING_READER = `<!doctype html><html><body><main id="main">Opening this page…</main><script>
parent.postMessage({ type: 'oo-rem-query', id: 'ask-1', params: { op: 'page', record: 'people/ada-lovelace.md' } }, '*');
addEventListener('message', function (event) {
  if (event.source !== parent || !event.data || event.data.type !== 'oo-rem-result') return;
  document.getElementById('main').textContent = event.data.ok ? event.data.result.record.text : 'Failed: ' + event.data.error;
});
</script></body></html>`

function wikiResult(scenario: Scenario, requestId: unknown, reads: number, op?: unknown, record?: unknown) {
  // A Host whose snapshot cache was cleared builds it in the background and
  // answers "preparing" until it is ready (connectonion#3573).
  if (scenario === 'wiki-preparing-forever' || (scenario === 'wiki-preparing' && reads < 3)) return {
    type: 'WIKI_RESULT', request_id: requestId, ok: false,
    error: 'REM is preparing your remote snapshot. Try again shortly.',
  }
  if (scenario === 'wiki-query' && op === 'page') {
    return record === 'people/ada-lovelace.md'
      ? { type: 'WIKI_RESULT', request_id: requestId, ok: true,
          result: { record: { path: record, text: 'Ada Lovelace wrote the first published algorithm.' }, source_context: {} } }
      : { type: 'WIKI_RESULT', request_id: requestId, ok: false, error: `No page ${record} in this notebook` }
  }
  if (scenario === 'wiki-query') return { type: 'WIKI_RESULT', request_id: requestId, ok: true, html: QUERYING_READER }
  if (scenario === 'wiki' || scenario === 'wiki-preparing' || scenario === 'wiki-pair') return { type: 'WIKI_RESULT', request_id: requestId, ok: true, html: WIKI_HTML }
  // A reader whose page replaces itself after it loads: the backstop must still catch it.
  if (scenario === 'wiki-navigates') return {
    type: 'WIKI_RESULT', request_id: requestId, ok: true,
    html: WIKI_HTML + '<script>setTimeout(function () { location.href = "about:blank" }, 2000)</script>',
  }
  return {
    type: 'WIKI_RESULT', request_id: requestId, ok: false,
    error: scenario === 'wiki-denied'
      ? 'co rem is available only to the Host owner'
      : 'co rem is not available on this Host',
  }
}

const WIKI_SCENARIOS: Scenario[] = ['wiki', 'wiki-denied', 'wiki-unavailable', 'wiki-navigates', 'wiki-preparing', 'wiki-preparing-forever', 'wiki-refused', 'wiki-pair', 'wiki-query']
/** The one-time code `co rem open --live --pair` puts in the link (connectonion#3699). */
export const PAIR_CODE = 'test-pair-code'

const send = (ws: WebSocketRoute, frame: Record<string, unknown>) =>
  ws.send(JSON.stringify(frame))

const approvalEvent = {
  id: 'approval-event-1',
  tool_call_id: 'call-1',
  tool: 'bash:uname',
  arguments: { command: 'uname -a' },
  description: 'Run `uname -a`',
}

function codexPermissionState(
  revision: number,
  activeOptionId = 'codex:workspace-ask',
  hostMode = 'auto',
) {
  const ceiling = hostMode === 'full-access' ? 2 : hostMode === 'auto' ? 1 : 0
  const definitions = [
    ['codex:read-only', ':read-only', 'user', 'Read Only', 'Codex can inspect the workspace but cannot change it.', 0, 'standard'],
    ['codex:workspace-ask', ':workspace', 'user', 'Ask for approval', 'Codex can work in the workspace and asks before protected actions.', 1, 'standard'],
    ['codex:workspace-auto', ':workspace', 'auto', 'Approve for me', 'Codex automatically reviews actions inside the workspace boundary.', 1, 'standard'],
    ['codex:full-access', ':danger-full-access', 'auto', 'Full Access', 'Codex can act outside the workspace boundary for the next provider turn.', 2, 'elevated'],
  ] as const
  return {
    provider: 'codex', activeOptionId, appliesTo: 'subsequent_turn', effectiveRevision: revision,
    options: definitions.map(([id, nativeProfileId, reviewer, label, description, required, risk]) => ({
      id, nativeProfileId, reviewer, label, description, risk,
      selectable: required <= ceiling,
      ...(required > ceiling && { disabledReason: `Host permission ceiling is ${hostMode === 'auto' ? 'Auto' : 'Read Only'}.` }),
    })),
  }
}

function claudePermissionState(revision: number) {
  return {
    provider: 'claude_code', activeOptionId: 'claude:accept-edits',
    appliesTo: 'subsequent_turn', effectiveRevision: revision,
    options: [
      { id: 'claude:plan', nativeProfileId: 'plan', reviewer: 'user', label: 'Plan', description: 'Claude Code can inspect and plan without applying changes.', risk: 'standard', selectable: true },
      { id: 'claude:default', nativeProfileId: 'default', reviewer: 'user', label: 'Default', description: 'Claude Code asks before actions that need permission.', risk: 'standard', selectable: true },
      { id: 'claude:accept-edits', nativeProfileId: 'acceptEdits', reviewer: 'provider', label: 'Accept edits', description: 'Claude Code may apply workspace edits while retaining its native checks.', risk: 'standard', selectable: true },
      { id: 'claude:auto', nativeProfileId: 'auto', reviewer: 'auto', label: 'Auto', description: 'Claude Code automatically handles permitted workspace actions.', risk: 'standard', selectable: true },
      { id: 'claude:bypass-permissions', nativeProfileId: 'bypassPermissions', reviewer: 'auto', label: 'Bypass permissions', description: 'Claude Code bypasses native permission prompts for the next provider turn.', risk: 'elevated', selectable: false, disabledReason: 'Host permission ceiling is Auto.' },
    ],
  }
}

/**
 * Intercept every relay socket and play `scenario`.
 *
 * `routeWebSocket` must be installed before the page navigates, otherwise the SDK
 * opens its socket against the real relay and the test silently becomes a live
 * integration test with none of the guarantees.
 */
export async function mockAgent(
  page: Page,
  scenario: Scenario = 'reply',
  // Fields the test wants to differ from PROFILE — `balance_usd` is the one that
  // matters, since the whole point is what the UI does as the credit runs out.
  overrides: Partial<typeof PROFILE> = {},
) {
  const profile = { ...PROFILE, ...overrides,
    ...(scenario === 'claude-station' && {
      name: 'Claude Code Station', model: 'claude-code', version: '1.8.8b4',
      balance_usd: undefined, tools: [], skills: [], provider_station: 'claude_code',
    }) }
  /** Per-call, so the drop scenario interrupts one connection rather than all of them. */
  let dropped = false
  /** How many times a client has handshaked. The only way to see a socket torn
   *  down and reopened behind the reader — the screen looks identical either way,
   *  which is what makes a screen-level assertion about it vacuous. */
  let connects = 0
  let activeSessionId = 'e2e-session'
  let stationControlRevision = 2
  let stationPhase: 'local_observing' | 'remote_controlling' = 'local_observing'
  let planInputs = 0
  let terminalErrorInputs = 0
  let codingAgentInputs = 0
  /** A Host reconnect replays the exact provider revision it last acknowledged. */
  let replayedProviderStateRevision = 1
  let activeCodexPermission = 'codex:workspace-ask'
  /** Authoritative policy changes only after the mock Host acknowledges OIP. */
  let currentMode = scenario === 'coding-agent-permissions' ? 'full-access' : 'auto'
  let currentTurnsLeft: number | null = currentMode === 'full-access' ? 8 : null
  let pendingModeAcknowledgement: (() => void) | null = null
  let onboarded = false
  let wikiReads = 0
  /** Every frame the client sent. The approval buttons differ only in the frame
   *  they produce — the UI is identical whichever one is wired to which — so the
   *  wire is the only place that difference is observable. */
  const sent: Record<string, unknown>[] = []

  // Every socket except Next's dev-mode hot reload. Which host the SDK dials
  // depends on what the relay record advertises — relay socket for a hosted agent,
  // the agent's own endpoint for a direct one — and the test should not care.
  await page.routeWebSocket(url => !url.pathname.includes('_next'), ws => {
    let connectedSessionId = activeSessionId
    ws.onMessage(raw => {
      const msg = JSON.parse(String(raw)) as {
        type: string
        prompt?: string
        session_id?: string
        mode?: string
        invocationId?: string
        requestId?: string
        request_id?: string
        pairingCode?: string
        from?: string
        op?: string
        record?: string
        payload?: { invite_code?: string }
        action?: string
        sessionId?: string
        stateRevision?: number
        text?: string
        optionId?: string
        confirmRisk?: boolean
      }
      sent.push(msg)

      // An offline agent answers nothing. Replying to CONNECT with a profile is
      // proof of life, and the app is right to treat it as such — which is why
      // this scenario still reported "online" after its endpoints and relay were
      // taken away. Offline has to mean silence.
      if (scenario === 'offline') return

      if (msg.type === 'CONNECT') {
        connectedSessionId = msg.session_id || connectedSessionId
        activeSessionId = connectedSessionId
        // The gate answers CONNECT instead of granting it. Unreachable with the
        // agents in use today — both take invite codes only — which is why this
        // branch drifted far enough to promise a charge it never made.
        // A Host on connectonion 1.9.8a13+ refuses a browser it has never seen at CONNECT,
        // naming it (#3699); while the owner holds a pairing code it asks for that instead.
        if (scenario === 'wiki-refused') {
          setTimeout(() => send(ws, { type: 'ERROR', message: 'forbidden: Denied by fast rules',
            code: 'not_allowed', identity: msg.from }), 0)
          return
        }
        if (scenario === 'wiki-pair' && !onboarded) {
          setTimeout(() => send(ws, { type: 'ONBOARD_REQUIRED', identity: msg.from, methods: ['pair'] }), 0)
          return
        }
        if (scenario === 'onboard-payment' || scenario === 'onboard-success' || scenario === 'owner-link' || ((scenario === 'pr-evidence' || scenario === 'density-next-task') && !onboarded)) {
          send(ws, {
            type: 'ONBOARD_REQUIRED',
            methods: ['invite_code', 'payment'],
            payment_amount: 12,
            payment_address: PAYEE_ADDRESS,
          })
          return
        }
        connects += 1
        // A real WebSocket delivers the Host reply in a later event-loop turn.
        // Preserve that boundary: Playwright's in-page route can otherwise answer
        // synchronously inside send(CONNECT), before the SDK installs its waiter.
        setTimeout(() => {
          send(ws, {
            type: 'CONNECTED',
            // The SDK sends signed session requests (WIKI_READ among them) only to a
            // Host that negotiated session-sync, as every Host with WIKI_READ does.
            protocol: { name: 'oip', version: '0.1', ...((scenario === 'claude-station' || WIKI_SCENARIOS.includes(scenario)) && { extensions: { 'session-sync': '0.1' } }) },
            session_id: connectedSessionId,
            status: scenario === 'mode-disconnect' && connects > 1 ? 'connected' : 'idle',
            session_modes: {
              currentModeId: currentMode,
              turnsLeft: currentTurnsLeft,
              availableModes: [
                { id: 'read-only', name: 'Read only' },
                { id: 'auto', name: 'Auto' },
                { id: 'full-access', name: 'Full access' },
              ],
            },
          })
          send(ws, { type: 'AGENT_PROFILE', ...profile })
          if (scenario === 'claude-station' && connectedSessionId === 'station-session') {
            send(ws, { type: 'provider_invocation', invocationId: 'claude_code:station',
              parentToolCallId: 'station', provider: 'claude_code', providerDisplayName: 'Claude Code',
              status: stationPhase === 'local_observing' ? 'running' : 'completed',
              stateRevision: stationControlRevision, sessionId: 'claude-native-session' })
            send(ws, { type: 'provider_session', invocationId: 'claude_code:station',
              owner: stationPhase === 'local_observing' ? 'terminal' : 'browser',
              phase: stationPhase, stateRevision: stationControlRevision })
          }
          if ((scenario === 'coding-agent-stop-ack-no-terminal' || scenario === 'coding-agent-stop-no-ack') && codingAgentInputs > 0) {
            // A realistic reconnect does not invent a terminal event. It can
            // replay the provider's old waiting snapshot and approval envelope;
            // the browser's current-tab Stop barrier must keep that replay from
            // becoming actionable again.
            send(ws, {
              type: 'provider_invocation', invocationId: 'codex:call-7',
              parentToolCallId: 'call-7', provider: 'codex',
              providerDisplayName: 'Codex', taskTitle: 'Build and verify the requested C program',
              currentSummary: 'Waiting for your decision', status: 'awaiting_approval',
              stateRevision: replayedProviderStateRevision,
            })
            send(ws, {
              type: 'approval_needed', id: 'approval-codex-after-reload', tool: 'codex',
              arguments: {}, provider: 'codex', invocationId: 'codex:call-7',
              parentToolCallId: 'call-7', activityId: 'review',
              providerApproval: {
                action: 'Inspect the workspace',
                scope: 'This Work Room only',
                reason: 'Check the requested workspace result before continuing',
                scopeClassification: 'workroom',
                allowOnce: true,
                allowSession: false,
                files: ['sort.c', 'test_sort.c'],
              },
            })
          }
          // Pushed on connect for agents that ship one. Its arrival is what flips
          // hasControlCenter, which is what gives the workspace its Control Center.
          if (scenario === 'control-center-starter') send(ws, { type: SNAPSHOT_FRAME, html: STARTER_CONTROL_CENTER_HTML })
          if (scenario === 'control-center-link') send(ws, { type: SNAPSHOT_FRAME, html: CONTROL_CENTER_WITH_LINK })
          // A Host on connectonion 1.9.7rc14+: the renamed frame, then the old one, identical.
          if (scenario === 'control-center-both-frames' || scenario === 'control-center-new-frame') {
            send(ws, { type: RENAMED_SNAPSHOT_FRAME, html: CONTROL_CENTER_HTML, session_id: connectedSessionId })
          }
          if (scenario === 'control-center-both-frames') {
            send(ws, { type: SNAPSHOT_FRAME, html: CONTROL_CENTER_HTML, session_id: connectedSessionId })
          }
          if (scenario === 'control-center' || scenario === 'control-center-approval' || scenario === 'control-center-drains' || scenario === 'control-center-error' || scenario === 'control-center-drop' || scenario === 'pr-evidence') send(ws, { type: SNAPSHOT_FRAME, html: CONTROL_CENTER_HTML })
        }, 0)

        // The connection goes away after it was working: a tunnel, a handover
        // between wifi and cellular, the screen locking. Closed here rather than
        // on INPUT because sending from the landing page navigates to the session
        // page, which opens a *fresh* socket — an INPUT-triggered close lands on
        // the socket already being torn down and the session never notices.
        return
      }

      if (msg.type === 'WIKI_READ') {
        if (WIKI_SCENARIOS.includes(scenario)) send(ws, wikiResult(scenario, msg.request_id, ++wikiReads, msg.op, msg.record))
        return
      }

      if (scenario === 'claude-station' && msg.type === 'PROVIDER_STATION_ATTACH') {
        send(ws, { type: 'PROVIDER_STATION_ATTACH_ACK', request_id: msg.request_id,
          accepted: msg.pairingCode === 'test-pairing-code',
          sessionId: 'station-session' })
        return
      }
      if (scenario === 'claude-station' && msg.type === 'PROVIDER_CONTROL') {
        stationControlRevision += 1
        stationPhase = msg.action === 'take' ? 'remote_controlling' : 'local_observing'
        send(ws, { type: 'PROVIDER_CONTROL_ACK', request_id: msg.request_id,
          accepted: true, stateRevision: stationControlRevision })
        if (msg.action === 'take') send(ws, { type: 'provider_invocation',
          invocationId: 'claude_code:station', parentToolCallId: 'station',
          provider: 'claude_code', status: 'completed', stateRevision: stationControlRevision })
        send(ws, { type: 'provider_session', invocationId: 'claude_code:station',
          owner: stationPhase === 'local_observing' ? 'terminal' : 'browser',
          phase: stationPhase, stateRevision: stationControlRevision })
        return
      }
      if (scenario === 'claude-station' && msg.type === 'PROVIDER_INPUT') {
        send(ws, { type: 'PROVIDER_INPUT_ACK', requestId: msg.requestId,
          invocationId: 'claude_code:station', accepted: true,
          stateRevision: msg.stateRevision })
        send(ws, { type: 'provider_invocation', invocationId: 'claude_code:web-turn',
          parentToolCallId: 'web-turn', provider: 'claude_code', status: 'completed',
          stateRevision: 1, continuationOf: 'claude_code:station',
          workroomId: 'claude_code:station' })
        send(ws, { type: 'provider_message', provider: 'claude_code',
          invocationId: 'claude_code:web-turn', parentToolCallId: 'web-turn',
          messageId: 'web-reply', role: 'assistant', text: 'STATION_WEB_OK',
          workroomId: 'claude_code:station' })
        return
      }

      // Another device showing this session answered first. The Host refuses the
      // late answer by the request it named and applies nothing
      // (connectonion#1692); the turn goes on over there, so nothing else comes.
      if (
        (scenario === 'stale-approval' && msg.type === 'APPROVAL_RESPONSE')
        || (scenario === 'stale-ask-user' && msg.type === 'ASK_USER_RESPONSE')
      ) {
        send(ws, {
          type: 'ERROR', code: 'STALE_ANSWER', request_id: msg.request_id,
          message: 'That request was already answered.',
        })
        return
      }

      if (scenario === 'wiki-pair' && msg.type === 'ONBOARD_SUBMIT') {
        // Spent by its first use, as on the Host: a second browser with the same link is refused.
        if (onboarded || msg.payload?.invite_code !== PAIR_CODE) {
          send(ws, { type: 'ERROR', message: 'invite_code or payment required' })
          return
        }
        onboarded = true
        send(ws, { type: 'ONBOARD_SUCCESS', identity: msg.from, level: 'admin', message: 'This browser can now open co rem.' })
        send(ws, { type: 'CONNECTED', protocol: { name: 'oip', version: '0.1', extensions: { 'session-sync': '0.1' } },
          session_id: connectedSessionId, status: 'idle' })
        send(ws, { type: 'AGENT_PROFILE', ...profile })
        return
      }

      // A browser that is already in stays connected; the Host only answers the code.
      if (scenario === 'owner-link-guest' && msg.type === 'ONBOARD_SUBMIT') {
        send(ws, { type: 'ONBOARD_SUCCESS', identity: msg.from, level: 'admin', message: "This agent now knows this browser as its owner's." })
        return
      }

      if ((scenario === 'pr-evidence' || scenario === 'onboard-success' || scenario === 'owner-link' || scenario === 'density-next-task') && msg.type === 'ONBOARD_SUBMIT') {
        onboarded = true
        send(ws, { type: 'ONBOARD_SUCCESS', level: 'contact', message: 'Invite accepted' })
        send(ws, {
          type: 'CONNECTED',
          protocol: { name: 'oip', version: '0.1' },
          session_id: connectedSessionId,
          status: 'idle',
          session_modes: {
            currentModeId: currentMode,
            turnsLeft: currentTurnsLeft,
            availableModes: [
              { id: 'read-only', name: 'Read only' },
              { id: 'auto', name: 'Auto' },
              { id: 'full-access', name: 'Full access' },
            ],
          },
        })
        send(ws, { type: 'AGENT_PROFILE', ...profile })
        send(ws, { type: SNAPSHOT_FRAME, html: CONTROL_CENTER_HTML })
        return
      }

      if (msg.type === 'mode_change') {
        const modeId = msg.mode
        if (!modeId) return

        if (scenario === 'mode-reject') {
          send(ws, { type: 'ERROR', code: -32000, message: 'Session is busy' })
          return
        }
        if (scenario === 'mode-disconnect') {
          ws.close({ code: 1006, reason: 'connection lost before mode acknowledgement' })
          return
        }

        const acknowledge = () => {
          currentMode = modeId
          currentTurnsLeft = modeId === 'full-access' ? 8 : null
          send(ws, {
            type: 'mode_changed',
            session_id: connectedSessionId,
            mode: modeId,
            ...(currentTurnsLeft !== null && { turns_left: currentTurnsLeft }),
          })
        }
        if (scenario === 'mode-delay') pendingModeAcknowledgement = acknowledge
        else acknowledge()
        return
      }

      if (msg.type === 'PROVIDER_PERMISSION_CHANGE'
        && msg.invocationId === 'codex:call-7'
        && typeof msg.stateRevision === 'number'
        && typeof msg.optionId === 'string') {
        const nextRevision = msg.stateRevision + 1
        activeCodexPermission = msg.optionId
        replayedProviderStateRevision = nextRevision
        const providerPermission = codexPermissionState(
          nextRevision,
          activeCodexPermission,
          currentMode,
        )
        send(ws, {
          type: 'PROVIDER_PERMISSION_ACK', requestId: msg.requestId,
          invocationId: 'codex:call-7', accepted: true,
          stateRevision: nextRevision, providerPermission,
        })
        send(ws, {
          type: 'provider_invocation', invocationId: 'codex:call-7',
          parentToolCallId: 'call-7', provider: 'codex',
          providerDisplayName: 'Codex', taskTitle: 'Build and verify the requested C program',
          currentSummary: 'Working in the selected workspace',
          sessionId: 'codex-session-1', status: 'running',
          stateRevision: nextRevision, workroomId: 'codex:call-7', providerPermission,
        })
        return
      }

      if (msg.type === 'PROVIDER_INTERRUPT') {
        if (
          msg.invocationId === 'codex:call-7'
          && codingAgentInputs > 0
          && (
            scenario === 'coding-agent'
            || scenario === 'coding-agent-completed'
            || scenario === 'coding-agent-failed'
            || scenario === 'coding-agent-long-approval'
            || scenario === 'coding-agent-stale-approval'
            || scenario === 'coding-agent-stop-ack-no-terminal'
            || scenario === 'coding-agent-stop-no-ack'
            || scenario === 'coding-agent-stop-delayed-ack'
            || scenario === 'coding-agent-stop-fresh-state'
            || scenario === 'coding-agent-stop-rejected'
          )
        ) {
          if (typeof msg.stateRevision === 'number'
            && Number.isSafeInteger(msg.stateRevision)
            && msg.stateRevision > 0) {
            replayedProviderStateRevision = msg.stateRevision
          }
          const respondToInterrupt = () => {
            // A missing Host response is a real-world failure distinct from a
            // valid acknowledgement that awaits a terminal provider event.
            // The React SDK must fail closed, then keep the persisted barrier
            // through a stale replay after refresh.
            if (scenario === 'coding-agent-stop-no-ack') return
            const accepted = scenario !== 'coding-agent-stop-rejected'
            send(ws, {
              type: 'PROVIDER_INTERRUPT_ACK',
              requestId: msg.requestId,
              invocationId: 'codex:call-7',
              accepted,
              stateRevision: msg.stateRevision,
              ...(!accepted && { reason: 'not_active' }),
            })
            if (!accepted) {
            // A reconnect can replay the approval snapshot immediately after a
            // rejected interrupt. The UI must keep this invocation unconfirmed
            // until OIP provides a fresh, correlated provider-state revision.
            send(ws, {
              type: 'provider_invocation', invocationId: 'codex:call-7',
              parentToolCallId: 'call-7', provider: 'codex',
              providerDisplayName: 'Codex', status: 'awaiting_approval',
              currentSummary: 'Waiting for your decision',
              stateRevision: msg.stateRevision,
            })
            send(ws, {
              type: 'approval_needed', id: 'approval-codex-after-stop-reject', tool: 'codex',
              arguments: {}, provider: 'codex', invocationId: 'codex:call-7',
              parentToolCallId: 'call-7', activityId: 'review',
              providerApproval: {
                action: 'Inspect the workspace',
                scope: 'This Work Room only',
                reason: 'Check the requested workspace result before continuing',
                scopeClassification: 'workroom',
                allowOnce: true,
                allowSession: false,
                files: ['sort.c', 'test_sort.c'],
              },
            })
              return
            }
            if (scenario === 'coding-agent-stop-ack-no-terminal' || scenario === 'coding-agent-stop-delayed-ack') {
            // The Host ACK is not a terminal provider event. A stale/replayed
            // approval must remain hidden until the provider itself reports a
            // fresh terminal state.
            send(ws, {
              type: 'provider_invocation', invocationId: 'codex:call-7',
              parentToolCallId: 'call-7', provider: 'codex',
              providerDisplayName: 'Codex', status: 'awaiting_approval',
              currentSummary: 'Waiting for your decision',
              stateRevision: msg.stateRevision,
            })
            send(ws, {
              type: 'approval_needed', id: 'approval-codex-after-stop-ack', tool: 'codex',
              arguments: {}, provider: 'codex', invocationId: 'codex:call-7',
              parentToolCallId: 'call-7', activityId: 'review',
              providerApproval: {
                action: 'Inspect the workspace',
                scope: 'This Work Room only',
                reason: 'Check the requested workspace result before continuing',
                scopeClassification: 'workroom',
                allowOnce: true,
                allowSession: false,
                files: ['sort.c', 'test_sort.c'],
              },
            })
              return
            }
            if (scenario === 'coding-agent-stop-fresh-state') {
              // This is a genuinely newer Host state, not a replay. It proves
              // that the previous Stop barrier can be released and lets the
              // reader act on the new, explicitly parked approval.
              send(ws, {
                type: 'provider_invocation', invocationId: 'codex:call-7',
                parentToolCallId: 'call-7', provider: 'codex',
                providerDisplayName: 'Codex', status: 'awaiting_approval',
                currentSummary: 'Waiting for your decision',
                stateRevision: typeof msg.stateRevision === 'number'
                  ? msg.stateRevision + 1
                  : 2,
              })
              send(ws, {
                type: 'approval_needed', id: 'approval-codex-after-fresh-state', tool: 'codex',
                arguments: {}, provider: 'codex', invocationId: 'codex:call-7',
                parentToolCallId: 'call-7', activityId: 'review',
                providerApproval: {
                  action: 'Inspect the workspace',
                  scope: 'This Work Room only',
                  reason: 'Check the requested workspace result before continuing',
                  scopeClassification: 'workroom',
                  allowOnce: true,
                  allowSession: false,
                  files: ['sort.c', 'test_sort.c'],
                },
              })
              return
            }
            send(ws, {
              type: 'provider_invocation', invocationId: 'codex:call-7',
              parentToolCallId: 'call-7', provider: 'codex',
              providerDisplayName: 'Codex', status: 'cancelled',
              currentSummary: 'The provider stopped',
              resultSummary: 'The provider stopped',
              stateRevision: typeof msg.stateRevision === 'number'
                ? msg.stateRevision + 1
                : 2,
            })
          }
          if (scenario === 'coding-agent-stop-delayed-ack') {
            // Makes the in-flight Host state observable. A fast Promise alone
            // cannot prove the header, button and live region agree while it
            // is actually waiting for authority.
            setTimeout(respondToInterrupt, 1_000)
          } else {
            respondToInterrupt()
          }
        }
        return
      }

      if (msg.type === 'PROVIDER_INPUT') {
        if (msg.invocationId === 'claude_code:call-8' && scenario === 'coding-agent-claude-completed') {
          const text = msg.text?.trim()
          send(ws, {
            type: 'PROVIDER_INPUT_ACK', requestId: msg.requestId,
            invocationId: 'claude_code:call-8', accepted: Boolean(text),
            reason: text ? undefined : 'invalid_request', stateRevision: msg.stateRevision,
          })
          if (!text) return
          send(ws, {
            type: 'provider_message', provider: 'claude_code',
            invocationId: 'claude_code:call-8', parentToolCallId: 'call-8',
            messageId: `user:${msg.requestId}`, role: 'user', text,
            workroomId: 'claude_code:call-8',
          })
          send(ws, {
            type: 'provider_message', provider: 'claude_code',
            invocationId: 'claude_code:call-8', parentToolCallId: 'call-8',
            messageId: `assistant:${msg.requestId}`, role: 'assistant',
            text: 'I continued the same Claude Code session and verified the requested follow-up.',
            workroomId: 'claude_code:call-8',
          })
          return
        }
        if (
          msg.invocationId === 'codex:call-7'
          && codingAgentInputs > 0
          && (
            scenario === 'coding-agent'
            || scenario === 'coding-agent-completed'
            || scenario === 'coding-agent-failed'
            || scenario === 'coding-agent-long-approval'
            || scenario === 'coding-agent-stale-approval'
            || scenario === 'coding-agent-stop-ack-no-terminal'
            || scenario === 'coding-agent-stop-no-ack'
            || scenario === 'coding-agent-stop-delayed-ack'
            || scenario === 'coding-agent-stop-fresh-state'
            || scenario === 'coding-agent-stop-rejected'
          )
        ) {
          const text = msg.text?.trim()
          if (!text) {
            send(ws, {
              type: 'PROVIDER_INPUT_ACK',
              requestId: msg.requestId,
              invocationId: 'codex:call-7',
              accepted: false,
              reason: 'invalid_request',
            })
            return
          }
          send(ws, {
            type: 'PROVIDER_INPUT_ACK',
            requestId: msg.requestId,
            invocationId: 'codex:call-7',
            accepted: true,
            stateRevision: msg.stateRevision,
          })
          // This is deliberately a native provider conversation frame rather
          // than a new INPUT/OUTPUT pair. It proves the Work Room composer did
          // not feed its text back into the outer chat agent.
          send(ws, {
            type: 'provider_message', provider: 'codex',
            invocationId: 'codex:call-7', parentToolCallId: 'call-7',
            messageId: `user:${msg.requestId}`, role: 'user', text,
            workroomId: 'codex:call-7',
          })
          send(ws, {
            type: 'provider_message', provider: 'codex',
            invocationId: 'codex:call-7', parentToolCallId: 'call-7',
            messageId: `assistant:${msg.requestId}`, role: 'assistant',
            text: 'I added the reverse-order fixture and the recorded tests still pass.',
            workroomId: 'codex:call-7',
          })
        }
        return
      }

      if (msg.type !== 'INPUT') return

      if (scenario === 'pr-evidence') {
        send(ws, { type: 'thinking', id: 'evidence-thinking', status: 'done' })
        send(ws, {
          type: 'OUTPUT',
          result: `Completed the release prompt: ${msg.prompt}`,
          session: { session_id: connectedSessionId },
        })
        send(ws, { type: SNAPSHOT_FRAME, html: UPDATED_CONTROL_CENTER_HTML })
        return
      }

      // Keep the turn running until the test presses Stop. The mock records the
      // resulting OIP frame; React, not O Chat, owns that wire contract.
      if (scenario === 'cancel') {
        send(ws, { type: 'thinking', id: 't1', status: 'running' })
        return
      }

      if (scenario === 'density-next-task' && sent.filter(frame => frame.type === 'INPUT').length > 1) {
        send(ws, { type: 'llm_call', id: 'current-task-thinking', model: 'co/gemini-3.8-flash' })
        return
      }

      if (scenario === 'density-next-task' || scenario === 'density-review' || scenario === 'density-stream' || scenario === 'density-follow-up') {
        send(ws, { type: SNAPSHOT_FRAME, html: CONTROL_CENTER_HTML })
        send(ws, { type: 'plan', session_id: connectedSessionId, entries: [
          { content: 'Create rust-release-agent with Cargo.toml, src/main.rs, a unit test, and README.md', priority: 'high', status: 'completed' },
          { content: 'Run cargo test and verify the CLI output matches the requested result', priority: 'medium', status: 'completed' },
        ] })
        for (let index = 0; index < 12; index++) {
          const summary = ['Inspect project files', 'Create the CLI project', 'Compile and run the tests', 'Verify the release output'][index % 4]
          send(ws, { type: 'tool_call', id: `density-tool-${index}`, name: 'bash',
            args: { command: `echo verified-step-${index + 1}` }, summary, status: 'running' })
          send(ws, { type: 'tool_result', id: `density-tool-${index}`, name: 'bash',
            summary, status: 'done', result: 'Verified successfully', timing_ms: 380 })
        }
        send(ws, { type: 'llm_call', id: 'density-usage', model: 'co/gemini-3.8-flash' })
        send(ws, { type: 'llm_result', id: 'density-usage', status: 'success', model: 'co/gemini-3.8-flash', duration_ms: 2400,
          usage: { total_tokens: 25890, input_tokens_uncached: 4120, cache_read_input_tokens: 21100, output_tokens: 670, cost: 0.04 } })
        const result = '## Your release CLI is ready\n\nCreated **rust-release-agent** and verified its output. All tests passed.\n\n### What you can use\n\n- **CLI:** prints the requested release status as JSON.\n- **Tests:** cover the output format and release values.\n- **README:** includes the commands to build and run it.\n\nRun `cargo run` from the project folder to use it. No other project files were changed.'
        if (scenario === 'density-stream') {
          send(ws, { type: 'assistant', id: 'density-reply', content: '## Your release CLI is ready' })
          setTimeout(() => send(ws, { type: 'assistant', id: 'density-reply', content: result }), 350)
          setTimeout(() => send(ws, { type: 'OUTPUT', result, session: { session_id: connectedSessionId } }), 600)
        } else {
          send(ws, { type: 'OUTPUT', result, session: { session_id: connectedSessionId } })
          if (scenario === 'density-follow-up') setTimeout(() => send(ws, {
            type: 'assistant', id: 'additional-result',
            content: 'Additional verification is available.\n\nThe subsequent check completed successfully.\n\nYou can inspect this later message without losing your reading position.',
          }), 1200)
        }
        return
      }

      if (scenario === 'todo-list') {
        planInputs += 1
        const entries = planInputs === 1
          ? [
              { content: 'Inspect history', priority: 'high', status: 'completed' },
              { content: 'Implement the React boundary', priority: 'medium', status: 'in_progress' },
              {
                content: 'Verify current-plan-panel-does-not-overflow-at-375px-with-a-long-unbroken-identifier',
                priority: 'low',
                status: 'pending',
              },
            ]
          : planInputs === 2
            ? [{ content: 'Replacement step', priority: 'high', status: 'in_progress' }]
            : []
        send(ws, { type: 'plan', session_id: connectedSessionId, entries })
        const result = msg.prompt === 'Show a detailed plan report'
          ? Array.from({ length: 50 }, (_, i) => `Report section ${i + 1}: completed a verified project step.`).join('\n\n')
          : `Plan update ${planInputs}`
        send(ws, { type: 'OUTPUT', result, session: { session_id: connectedSessionId } })
        return
      }

      // Credit is spent while the run goes on. The agent republishes its profile
      // with the new balance, which is the only way the reader learns before it
      // runs out — the number they saw on arrival is already stale.
      if (scenario === 'balance-drains' || scenario === 'control-center-drains') {
        send(ws, { type: 'thinking', id: 't1', status: 'done' })
        send(ws, { type: 'OUTPUT', result: 'Working on it.', session: { session_id: connectedSessionId } })
        setTimeout(() => send(ws, { type: 'AGENT_PROFILE', ...profile, balance_usd: 0.35 }), 1200)
        // …and then the reader tops up, which the agent republishes in turn.
        setTimeout(() => send(ws, { type: 'AGENT_PROFILE', ...profile, balance_usd: 20 }), 3200)
        return
      }

      // An agent that starts open and gates partway through. There is a
      // conversation behind this one, so it must keep the in-transcript card
      // rather than getting the wall — the thread has to stay readable.
      if (scenario === 'gate-midway') {
        send(ws, { type: 'ONBOARD_REQUIRED', methods: ['invite_code'] })
        return
      }

      // The connection goes away mid-run: a tunnel, a wifi/cellular handover, the
      // screen locking. Dropped on INPUT rather than on CONNECT because both the
      // landing page and the session page open a socket, and only the one that has
      // received an INPUT is certainly the session's — closing on CONNECT can kill
      // the landing page's socket, which is about to be discarded anyway, and the
      // session then sits there perfectly connected.
      // Once, then the tunnel ends. A scenario that drops every socket can show
      // the disconnected state but never whether the way back out of it works —
      // reconnect would reopen straight into another drop.
      if ((scenario === 'drop' || scenario === 'control-center-drop') && !dropped) {
        dropped = true
        send(ws, { type: 'thinking', id: 't1', status: 'done' })
        setTimeout(() => ws.close({ code: 1006, reason: 'connection lost' }), 800)
        return
      }

      if (scenario === 'error-once') {
        terminalErrorInputs += 1
        if (terminalErrorInputs === 1) {
          send(ws, { type: 'ERROR', message: 'temporary agent failure' })
          return
        }
      }

      if (scenario === 'error' || scenario === 'control-center-error') {
        send(ws, { type: 'ERROR', message: 'the agent ran out of credits' })
        return
      }

      // The agent stops and puts a question to the reader. The run parks here —
      // nothing else arrives until they answer — which is the whole point of the
      // card, and why it needs to be reachable and obvious.
      if (scenario === 'ask-user' || scenario === 'stale-ask-user') {
        send(ws, {
          type: 'ask_user',
          id: 'q1',
          text: 'Which environment should I deploy to?',
          options: ['staging', 'production'],
        })
        return
      }

      send(ws, { type: 'thinking', id: 't1', status: 'running' })

      if (scenario === 'coding-agent-claude' || scenario === 'coding-agent-claude-completed') {
        const completed = scenario === 'coding-agent-claude-completed'
        send(ws, {
          type: 'tool_call', id: 'call-8', name: 'claude_code',
          args: { prompt: 'Inspect the reconnect boundary and explain the next step.' }, status: completed ? 'completed' : 'running',
        })
        send(ws, {
          type: 'provider_invocation', invocationId: 'claude_code:call-8',
          parentToolCallId: 'call-8', provider: 'claude_code',
          providerDisplayName: 'Claude Code', taskTitle: 'Build and verify the requested C program',
          currentSummary: 'Inspecting workspace context',
          permissionMode: 'default', sessionId: 'claude-session-1', status: completed ? 'completed' : 'running',
          resultSummary: completed ? 'Verified the reconnect boundary' : undefined,
          stateRevision: 1, workroomId: 'claude_code:call-8',
          providerPermission: claudePermissionState(1),
        })
        send(ws, {
          type: 'provider_activity', provider: 'claude_code', activityId: 'inspect-reconnect', sequence: 1,
          kind: 'inspect', status: 'running', title: 'Inspect the workspace',
          summary: 'Inspecting workspace context',
          parentToolCallId: 'call-8', invocationId: 'claude_code:call-8',
        })
        send(ws, {
          type: 'provider_message', provider: 'claude_code',
          invocationId: 'claude_code:call-8', parentToolCallId: 'call-8',
          messageId: 'user:initial', role: 'user',
          text: 'Inspect the reconnect boundary and explain the next step.',
          workroomId: 'claude_code:call-8',
        })
        send(ws, {
          type: 'provider_message', provider: 'claude_code',
          invocationId: 'claude_code:call-8', parentToolCallId: 'call-8',
          messageId: 'assistant:msg_01', role: 'assistant',
          text: 'I’ll inspect the current flow first, then summarize the safe reconnect step.',
          workroomId: 'claude_code:call-8',
        })
        return
      }

      if (scenario === 'cache-usage') {
        send(ws, {
          type: 'llm_call', id: 'llm-cache-1', model: 'co/gemini-3.7-flash',
        })
        // Real LLM events are separated by an upstream call. Preserve that
        // event-loop boundary instead of delivering start/result/output inside
        // one WebSocket callback, which races the route transition subscriber.
        setTimeout(() => send(ws, {
            type: 'llm_result', id: 'llm-cache-1', status: 'success',
            model: 'co/gemini-3.7-flash', duration_ms: 1234,
            usage: {
              input_tokens: 10_509,
              input_tokens_total: 10_509,
              input_tokens_uncached: 2_342,
              output_tokens: 4,
              total_tokens: 10_513,
              cached_tokens: 8_167,
              cache_read_input_tokens: 8_167,
              cache_write_input_tokens: 0,
              cache_metadata_status: 'reported',
              cost: 0.002385,
            },
          }), 100)
        setTimeout(() => send(ws, {
            type: 'OUTPUT', result: 'Cache accounting is visible.',
            session: { session_id: connectedSessionId },
          }), 200)
        return
      }

      if (scenario === 'coding-agent' || scenario === 'coding-agent-permissions' || scenario === 'coding-agent-completed' || scenario === 'coding-agent-failed' || scenario === 'coding-agent-long-approval' || scenario === 'coding-agent-stale-approval' || scenario === 'coding-agent-stop-ack-no-terminal' || scenario === 'coding-agent-stop-no-ack' || scenario === 'coding-agent-stop-delayed-ack' || scenario === 'coding-agent-stop-fresh-state' || scenario === 'coding-agent-stop-rejected') {
        codingAgentInputs += 1
        if (codingAgentInputs > 1) {
          send(ws, {
            type: 'provider_invocation', invocationId: 'codex:call-8',
            parentToolCallId: 'call-8', provider: 'codex',
            providerDisplayName: 'Codex', taskTitle: 'Implement and verify the requested change',
            currentSummary: 'Working in the selected workspace',
            sessionId: 'codex-session-1', status: 'running', stateRevision: 1,
          })
          send(ws, {
            type: 'provider_activity', provider: 'codex', activityId: 'changelog', sequence: 1,
            kind: 'file_change', status: 'completed', title: 'Update workspace files',
            summary: 'Workspace files updated', files: ['changelog.md'],
            parentToolCallId: 'call-8', invocationId: 'codex:call-8',
          })
          send(ws, {
            type: 'provider_invocation', invocationId: 'codex:call-8',
            parentToolCallId: 'call-8', provider: 'codex',
            providerDisplayName: 'Codex', taskTitle: 'Implement and verify the requested change',
            sessionId: 'codex-session-1', status: 'completed', elapsedMs: 900,
            stateRevision: 2,
            resultSummary: 'The provider completed its run',
          })
          send(ws, {
            type: 'OUTPUT', result: 'Changelog updated.',
            session: { session_id: connectedSessionId },
          })
          return
        }
        const taskSummary = 'Work inside /private/tmp/codex-workroom. Create sort.c and test_sort.c, compile with cc -std=c11 -Wall -Wextra -Werror, run sorting fixtures, inspect the output, and report the raw command transcript.'
        send(ws, {
          type: 'tool_call', id: 'call-7', name: 'codex',
          args: { prompt: taskSummary }, status: 'running',
        })
        send(ws, {
          type: 'provider_invocation', invocationId: 'codex:call-7',
          parentToolCallId: 'call-7', provider: 'codex',
          providerDisplayName: 'Codex', taskTitle: 'Build and verify the requested C program',
          taskSummary, currentSummary: 'Working in the selected workspace',
          permissionMode: 'manual', sessionId: 'codex-session-1', status: 'running',
          stateRevision: 1, workroomId: 'codex:call-7',
          providerPermission: codexPermissionState(1, activeCodexPermission, currentMode),
        })
        if (scenario === 'coding-agent-completed') {
          const messages = [
            ['assistant:older', 'assistant', 'An earlier request was already completed.'],
            ['user:current', 'user', msg.prompt === 'Review the completed C project' ? 'Create a C11 sorting project.\n\nRequirements:\n- Include sort.c and test_sort.c.\n- Cover sorted, reverse-order, empty, and duplicate-value inputs.\n- Compile with strict warnings and treat warnings as errors.\n- Run the test suite and verify the exact success output.\n- Keep all changes within this project.\n- Report the files created, tests run, and how to use the result.' : 'Create and verify the requested C program with strict warnings and tests.'],
            ['assistant:plan', 'assistant', 'I’ll create the isolated project and verify it independently.'],
            ['assistant:progress', 'assistant', 'The implementation is complete; I’m checking strict compilation now.'],
            ['assistant:result', 'assistant', 'Strict compilation and all requested tests passed.'],
          ] as const
          for (const [messageId, role, text] of messages) {
            send(ws, {
              type: 'provider_message', provider: 'codex',
              invocationId: 'codex:call-7', parentToolCallId: 'call-7',
              messageId, role, text, workroomId: 'codex:call-7',
            })
          }
        }
        const steps = [
          ['inspect-task', 'inspect', 'Inspect the workspace', 'Workspace inspection completed'],
          ['create-sort', 'file_change', 'Update workspace files', 'Workspace files updated', ['sort.c']],
          ['create-tests', 'file_change', 'Update workspace files', 'Workspace files updated', ['test_sort.c']],
          ['compile', 'command', 'Compile the requested C11 program', 'Compiled the requested C11 program'],
          ['fixture-one', 'command', 'Run the requested tests', 'Completed the requested tests'],
          ['fixture-two', 'command', 'Run the requested tests', 'Completed the requested tests'],
          ['test-suite', 'command', 'Run the requested tests', 'Completed the requested tests'],
          ['review', 'inspect', 'Inspect the workspace', 'Inspecting workspace context'],
        ] as const
        for (const [index, [activityId, kind, title, summary, files]] of steps.entries()) {
          const activityStatus = scenario === 'coding-agent-completed'
            ? 'completed'
            : scenario === 'coding-agent-failed'
              ? index === steps.length - 1 ? 'failed' : 'completed'
              : index === steps.length - 1 ? 'running' : 'completed'
          send(ws, {
            type: 'provider_activity', provider: 'codex', activityId, sequence: index + 1,
            kind, status: activityStatus, title, summary,
            ...(files && { files }),
            parentToolCallId: 'call-7', invocationId: 'codex:call-7',
          })
        }
        if (scenario === 'coding-agent-long-approval' || scenario === 'coding-agent-stale-approval') {
          if (scenario === 'coding-agent-long-approval') {
            for (const [messageId, role, text] of [
              ['user:approval', 'user', 'Inspect the workspace and continue only after I approve the bounded action.'],
              ['assistant:approval', 'assistant', 'I inspected the current state and need your approval before I continue.'],
            ] as const) {
              send(ws, {
                type: 'provider_message', provider: 'codex',
                invocationId: 'codex:call-7', parentToolCallId: 'call-7',
                messageId, role, text, workroomId: 'codex:call-7',
              })
            }
            send(ws, {
              type: 'provider_invocation', invocationId: 'codex:call-7',
              parentToolCallId: 'call-7', provider: 'codex',
              providerDisplayName: 'Codex', status: 'awaiting_approval',
              currentSummary: 'Waiting for your decision',
              stateRevision: 2,
            })
          }
          send(ws, {
            type: 'approval_needed', id: 'approval-codex-long', tool: 'codex',
            arguments: {},
            provider: 'codex', invocationId: 'codex:call-7',
            parentToolCallId: 'call-7', activityId: 'review',
            providerApproval: {
              action: 'Inspect the workspace',
              scope: 'This Work Room only',
              reason: 'Check the requested workspace result before continuing',
              scopeClassification: 'workroom',
              allowOnce: true,
              allowSession: false,
              files: ['sort.c', 'test_sort.c'],
            },
          })
          return
        }
        if (scenario === 'coding-agent-completed') {
          send(ws, {
            type: 'provider_invocation', invocationId: 'codex:call-7',
            parentToolCallId: 'call-7', provider: 'codex',
            providerDisplayName: 'Codex', status: 'completed', elapsedMs: 1_250,
            currentSummary: 'Completed the provider run after the recorded compilation and test checks',
            resultSummary: 'Completed the provider run after the recorded compilation and test checks',
            stateRevision: 2,
          })
        }
        if (scenario === 'coding-agent-failed') {
          send(ws, {
            type: 'provider_invocation', invocationId: 'codex:call-7',
            parentToolCallId: 'call-7', provider: 'codex',
            providerDisplayName: 'Codex', status: 'failed', elapsedMs: 800,
            errorSummary: 'The provider reported an error',
            stateRevision: 2,
          })
        }
        return
      }

      if (scenario === 'tools' || scenario === 'approval' || scenario === 'stale-approval' || scenario === 'control-center-approval') {
        send(ws, {
          type: 'tool_call',
          id: 'call-1',
          name: scenario === 'tools' ? 'inspect_system' : 'bash',
          args: { command: 'uname -a', description: 'check the kernel' },
          ...(scenario === 'tools' && {
            summary: 'Check the operating system',
          }),
          status: 'running',
        })
      }

      if (scenario === 'control-center-approval') {
        // Delayed on purpose: the case worth testing is an approval that arrives
        // while the reader is looking at Home, which means the test needs time to
        // switch panes before it lands. An approval that is already on screen when
        // you get there proves nothing about being told.
        setTimeout(() => {
          send(ws, { type: 'approval_needed', ...approvalEvent })
        }, 5000)
        return
      }

      if (scenario === 'approval' || scenario === 'stale-approval') {
        // The run parks here: no OUTPUT until the reader answers. That is the state
        // the approval card exists for, and the one worth a screenshot.
        send(ws, { type: 'approval_needed', ...approvalEvent })
        return
      }

      // A transcript with several kinds of card in it, which is what the reader
      // actually scrolls through — one card on its own never shows whether the
      // rows share a rhythm or each brings its own.
      if (scenario === 'busy') {
        send(ws, { type: 'tool_call', id: 'c1', name: 'read_file', summary: 'Read the page component', args: { file_path: 'src/app/page.tsx' }, status: 'running' })
        send(ws, { type: 'tool_result', id: 'c1', name: 'read_file', summary: 'Read the page component', status: 'done', result: 'export default function Page() {\n  return <main>hello</main>\n}', timing_ms: 210 })
        send(ws, { type: 'tool_call', id: 'c2', name: 'bash', summary: 'Build the site', args: { command: 'npm run build', description: 'build the site' }, status: 'running' })
        send(ws, { type: 'tool_result', id: 'c2', name: 'bash', summary: 'Build the site', status: 'done', result: '✓ Compiled successfully in 4.2s', timing_ms: 4200 })
        send(ws, { type: 'tool_call', id: 'c3', name: 'grep', summary: 'Find agent hook usage', args: { pattern: 'useAgentForHuman', path: 'components' }, status: 'running' })
        send(ws, { type: 'tool_result', id: 'c3', name: 'grep', summary: 'Find agent hook usage', status: 'done', result: 'components/chat/use-agent-sdk.ts:4', timing_ms: 90 })
        send(ws, { type: 'tool_call', id: 'c4', name: 'write_file', summary: 'Create the app layout', args: { file_path: 'src/app/layout.tsx', content: 'export default function Layout() {}' }, status: 'running' })
        send(ws, { type: 'tool_result', id: 'c4', name: 'write_file', summary: 'Create the app layout', status: 'done', result: 'written', timing_ms: 130 })
        send(ws, { type: 'thinking', id: 't1', status: 'done' })
        send(ws, {
          type: 'OUTPUT',
          result: 'Read the page, rebuilt the site, and updated the layout.\n\n```ts\nexport default function Layout({ children }: { children: React.ReactNode }) {\n  return <html><body>{children}</body></html>\n}\n```\n\nThe build finished in 4.2 seconds.',
          session: { session_id: connectedSessionId },
        })
        return
      }

      // Content that arrives in stages and ends up several viewports tall. The
      // stick-to-bottom logic watches content height rather than item count, so a
      // reply that lands in one frame would never exercise it — it has to grow
      // while the reader is sitting there.
      if (scenario === 'long-reply') {
        for (let i = 1; i <= 24; i++) {
          setTimeout(() => send(ws, {
            type: 'tool_call',
            id: `long-${i}`,
            name: 'read_file',
            args: { file_path: `src/step-${i}.ts` },
            status: 'running',
          }), i * 120)
          setTimeout(() => send(ws, {
            type: 'tool_result',
            id: `long-${i}`,
            name: 'read_file',
            status: 'done',
            result: Array.from({ length: 6 }, (_, n) => `step ${i} line ${n + 1}`).join('\n'),
            timing_ms: 40,
          }), i * 120 + 40)
        }
        setTimeout(() => send(ws, {
          type: 'OUTPUT',
          result: 'Walked every step. The last line is the one that matters.',
          session: { session_id: connectedSessionId },
        }), 3400)
        return
      }

      // A reply that grows in stages while the agent is still working, the way a
      // real model streams: the working line runs (llm_call, as the SDK maps it), the same assistant item gets
      // longer four times, then the run ends. Drives the streaming blur-in, the
      // status wave → check and the composer's stop state (#278, PR 2).
      if (scenario === 'stream-reply') {
        const reply = [
          'Read the project and found',
          'Read the project and found the build step that was failing.',
          'Read the project and found the build step that was failing. The layout imported a module that no longer exists,',
          'Read the project and found the build step that was failing. The layout imported a module that no longer exists, so I pointed it at the new path and the site builds again.',
        ]
        send(ws, { type: 'llm_call', id: 'stream-llm', model: 'co/gemini-3.8-flash' })
        reply.forEach((content, i) => setTimeout(() => send(ws, { type: 'assistant', id: 'stream-reply', content }), 700 + i * 700))
        setTimeout(() => {
          send(ws, { type: 'llm_result', id: 'stream-llm', status: 'success', model: 'co/gemini-3.8-flash', duration_ms: 3400,
            usage: { total_tokens: 1840, output_tokens: 96 } })
          send(ws, { type: 'OUTPUT', result: reply[reply.length - 1], session: { session_id: connectedSessionId } })
        }, 700 + reply.length * 700 + 600)
        return
      }

      if (scenario === 'tools') {
        send(ws, {
          type: 'tool_result',
          id: 'call-1',
          name: 'inspect_system',
          summary: 'Check the operating system',
          status: 'done',
          result: 'Darwin 23.1.0 arm64',
          timing_ms: 1240,
        })
      }

      send(ws, { type: 'thinking', id: 't1', status: 'done' })
      send(ws, {
        type: 'OUTPUT',
        result:
          scenario === 'tools'
            ? 'The machine reports `Darwin 23.1.0 arm64`.'
            : `You said: ${msg.prompt}`,
        session: { session_id: connectedSessionId },
      })
    })
  })

  // Before any socket exists the app resolves the agent over HTTP — the relay
  // directory first, then a direct /info probe. Both have to answer, or the page
  // renders the offline state and every screenshot is a picture of that instead
  // of the product.
  // The relay wraps the profile — {endpoints, relay, last_seen, profile} — while a
  // direct /info probe returns the profile flat. Returning the flat shape from both
  // is what made the sidebar show "ALL AGENTS OFFLINE" next to a landing page saying
  // online: the socket had a profile, the HTTP path could not read one.
  await page.route(/oo\.openonion\.ai\/api\/agents\//, route =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        // Offline means no route at all. Emptying `endpoints` while still
        // advertising a relay leaves the agent perfectly reachable — the SDK
        // derives `online` from having somewhere to dial, not from a field — so
        // this scenario reported "online" and never once produced the state it
        // is named for. Nothing used it, which is why nobody noticed.
        endpoints: scenario === 'offline' ? [] : ['https://scriptbot.example'],
        relay: scenario === 'offline' ? null : 'wss://oo.openonion.ai/ws',
        last_seen: new Date(0).toISOString(),
        profile,
      }),
    })
  )

  await page.route(/\/info(\?|$)/, route =>
    route.fulfill({
      status: scenario === 'offline' ? 503 : 200,
      contentType: 'application/json',
      headers: { 'cache-control': 'no-store' },
      body: JSON.stringify(profile),
    })
  )

  // Auth is a real round trip to the backend on a preview deploy. Answering it
  // here keeps the run hermetic and stops a backend hiccup failing a UI test.
  await page.route(/^https:\/\/oo\.openonion\.ai\/api\/v1\/auth(?:\/me)?$/, route =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ token: 'e2e-token', public_key: '0xe2e' }),
    })
  )

  return {
    /** Handshakes seen so far. */
    connects: () => connects,
    /** Frames of one type, in order. */
    sent: (type: string) => sent.filter(f => f.type === type),
    /** Release a deliberately parked Host mode acknowledgement. */
    acknowledgeMode: () => {
      const acknowledge = pendingModeAcknowledgement
      pendingModeAcknowledgement = null
      acknowledge?.()
    },
    /** Session identity the Host echoed from CONNECT. */
    sessionId: () => activeSessionId,
  }
}

/** A second agent, so agent-to-agent isolation can be observed at all. */
export const SECOND_ADDRESS =
  '0xb0b0feed4f1b8d3a6c5e9f2b1a4d7c8e0f3a6b9c2d5e8f1a4b7c0d3e6f9a1234'

export const SECOND_PROFILE = {
  ...PROFILE,
  address: SECOND_ADDRESS,
  name: 'Ledgerbot',
  balance_usd: 9.5,
  tools: ['read_file', 'search'],
  skills: [{ name: 'reconcile', description: 'Reconcile yesterday’s ledger' }],
}

/**
 * Two agents on one browser, each answering as itself.
 *
 * Everything else in this suite runs against a single agent, which cannot show
 * the failure that matters here: one agent's conversation appearing under
 * another. Each reply names its author, so a leak is visible in the transcript
 * rather than having to be inferred from which pane is showing.
 *
 * Routed by `payload.to` on the CONNECT frame — both agents' sockets match the
 * same URL pattern, so the address in the handshake is what tells them apart.
 */
export async function mockTwoAgents(page: Page) {
  const byAddress = (address: string) =>
    address === SECOND_ADDRESS ? SECOND_PROFILE : PROFILE

  await page.routeWebSocket(url => !url.pathname.includes('_next'), ws => {
    let target = AGENT_ADDRESS

    ws.onMessage(raw => {
      const msg = JSON.parse(String(raw)) as {
        type: string
        prompt?: string
        to?: string
      }

      if (msg.type === 'CONNECT') {
        target = msg.to ?? AGENT_ADDRESS
        const profile = byAddress(target)
        send(ws, {
          type: 'CONNECTED', protocol: { name: 'oip', version: '0.1' },
          session_id: `e2e-${profile.name}`, status: 'idle',
        })
        send(ws, { type: 'AGENT_PROFILE', ...profile })
        return
      }

      if (msg.type !== 'INPUT') return

      send(ws, { type: 'thinking', id: 't1', status: 'done' })
      send(ws, {
        type: 'OUTPUT',
        // Naming the author is the whole point: "you said X" from the wrong agent
        // is indistinguishable from the right one.
        result: `${byAddress(target).name} here. You said: ${msg.prompt}`,
        session: { session_id: `e2e-${byAddress(target).name}` },
      })
    })
  })

  await page.route(/oo\.openonion\.ai\/api\/agents\/(0x[0-9a-f]+)/, route => {
    const address = route.request().url().match(/(0x[0-9a-f]+)/)![1]
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        endpoints: [],
        relay: 'wss://oo.openonion.ai/ws',
        last_seen: new Date(0).toISOString(),
        profile: byAddress(address),
      }),
    })
  })

  await page.route(/^https:\/\/oo\.openonion\.ai\/api\/v1\/auth(?:\/me)?$/, route =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ token: 'e2e-token', public_key: '0xe2e' }),
    })
  )
}
