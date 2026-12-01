/**
 * @purpose Renders the agent-authored Control Center page in a sandboxed iframe and
 *   relays skill buttons and links explicitly marked for Chat.
 * @llm-note
 *   Safety: agent HTML is untrusted. Two browser-enforced layers, no DOMPurify:
 *   (1) sandbox="allow-scripts" (opaque origin) — the frame can't reach OChat's
 *   localStorage/keys/parent DOM; (2) the CSP + bridge wrapper from build-srcdoc
 *   (see its @llm-note) — only our bridge script runs, every agent <script>/onclick
 *   is blocked, and default-src 'none' blocks network egress. The bridge posts
 *   {skill,args} to the parent; the parent validates the skill and runs it through
 *   the normal chat send path, so a forged message can only ever produce a visible
 *   /skill turn.
 *
 *   Bridge messages are untrusted *intent*, so the allowlist check fails closed: a
 *   missing `skills` list (agent info still loading) runs nothing rather than
 *   accepting whatever name the frame supplies. The name is shape-checked too, since
 *   it is interpolated into a chat message — without that, a hostile Control Center could
 *   smuggle newlines and arbitrary prose into a user turn during the load window.
 */
'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { buildSrcDoc, generateNonce } from './build-srcdoc'
import { adminRequest, type AdminRequest } from './admin-request'
import { useWorkspaceSwitch } from './workspace-shell'

/** Skill names come from directory names: no spaces, no newlines, no separators. */
const SKILL_NAME = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/

function httpsLink(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 2048 || !value.startsWith('https://')
    || /[\s\p{Cc}<>\\]/u.test(value)) return null
  try {
    const url = new URL(value)
    return url.username || url.password ? null : url.href
  } catch {
    return null
  }
}

interface ControlCenterPaneProps {
  html: string | null
  /** User-invocable skills; a button only runs if its skill is in this list. */
  skills?: { name: string }[]
  onRunSkill: (skill: string, args?: string) => void
  onSendLink: (link: string) => boolean
  /** A confirmed Control Center admin command; the Host checks admins.txt again. */
  onAdminAction?: (request: AdminRequest) => void
  /** True while a snapshot could still arrive; false means this agent has no Home. */
  loading?: boolean
  className?: string
}

export function ControlCenterPane({ html, skills, onRunSkill, onSendLink, onAdminAction, loading, className }: ControlCenterPaneProps) {
  const iframeRef = useRef<HTMLIFrameElement>(null)
  const chooseView = useWorkspaceSwitch()?.choose
  // A Control Center is one self-contained page, so the frame should load exactly once.
  // The bridge cancels link clicks, but nothing stops a `<meta http-equiv="refresh">`
  // — neither the CSP (no `navigate-to` in any browser) nor the sandbox (which only
  // restricts navigating the *top* frame). A second load therefore means the page
  // navigated away from what we rendered, to a document under its own CSP. Replace
  // the frame rather than reload it: re-rendering the same srcDoc would let a
  // zero-delay refresh spin forever.
  const loadedFor = useRef<string | null>(null)
  const [blockedFor, setBlockedFor] = useState<string | null>(null)

  // Rebuild the srcDoc (with a fresh nonce) whenever the snapshot changes. An
  // unchanged snapshot is the same string, so React bails out and the iframe is not
  // reloaded — a run that didn't touch the Control Center leaves it exactly as it was.
  const srcDoc = useMemo(() => (html ? buildSrcDoc(html, generateNonce()) : null), [html])

  useEffect(() => {
    function onMessage(event: MessageEvent) {
      if (event.source !== iframeRef.current?.contentWindow) return
      const admin = adminRequest(event.data)
      // The question is ours, never the frame's: a custom page can label a
      // button anything, so the person reads what will actually happen.
      if (admin && onAdminAction && window.confirm(admin.question)) onAdminAction(admin)
      if (event.data?.type === 'ochat:link') {
        const link = httpsLink(event.data.href)
        if (link && onSendLink(link)) chooseView?.('chat')
        return
      }
      if (event.data?.type !== 'ochat:skill') return

      const skill = String(event.data.skill || '')
      if (!SKILL_NAME.test(skill)) return
      // Fails closed: until the skill list has loaded, nothing is invocable.
      if (!skills?.some((s) => s.name === skill)) return

      // Collapse whitespace so args can't break out of the single /skill line.
      const args = String(event.data.args || '').replace(/\s+/g, ' ').trim().slice(0, 500)
      onRunSkill(skill, args || undefined)
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [skills, onRunSkill, onSendLink, onAdminAction, chooseView])

  // Both are keyed on the current srcDoc, so a new snapshot is a fresh document
  // whose first load is expected again — no reset needed.
  const navigatedAway = blockedFor !== null && blockedFor === srcDoc

  if (navigatedAway) {
    return (
      <div className={className}>
        <div className="h-full flex items-center justify-center p-8 text-center">
          <p className="text-sm text-neutral-400">
            This Control Center tried to navigate away and was blocked. It is a
            single self-contained page. Links marked for Chat open from the conversation.
          </p>
        </div>
      </div>
    )
  }

  if (!srcDoc) {
    // Nothing on the wire says "this agent has no Control Center" — the Host simply never
    // sends one. So `loading` has to come from the caller (are we still connecting?),
    // or this pane sits on a spinner forever for every agent whose host predates the
    // feature.
    return (
      <div className={className}>
        <div className="h-full flex items-center justify-center p-8 text-center">
          <p className="text-sm text-neutral-400">
            {loading ? 'Loading Control Center…' : 'This agent has no Control Center yet.'}
          </p>
        </div>
      </div>
    )
  }

  return (
    <iframe
      ref={iframeRef}
      title="Agent Control Center"
      sandbox="allow-scripts"
      srcDoc={srcDoc}
      onLoad={() => {
        if (loadedFor.current !== srcDoc) { loadedFor.current = srcDoc; return }
        setBlockedFor(srcDoc)
      }}
      className={className}
    />
  )
}
