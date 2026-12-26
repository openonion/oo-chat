/**
 * @purpose The one-time code the owner's own links carry in their fragment (`#pair=…`): `co ai` opens the chat with
 *   one, and `co rem open --live --pair` prints one (connectonion#3699, #2506). The browser that sends it to the Host
 *   in a signed ONBOARD_SUBMIT is known as the owner's. A fragment never reaches O Chat's server.
 */

export function pairCodeFrom(hash: string): string | null {
  return new URLSearchParams(hash.replace(/^#/, '')).get('pair') || null
}

/** The address without the code: it is spent once used, and must not sit in history or a bookmark. */
export function forgetPairCode() {
  const params = new URLSearchParams(window.location.hash.replace(/^#/, ''))
  if (!params.has('pair')) return
  params.delete('pair')
  const rest = params.toString()
  window.history.replaceState(null, '', window.location.pathname + window.location.search + (rest ? `#${rest}` : ''))
}
