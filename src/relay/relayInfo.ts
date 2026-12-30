import { waitingOn } from '@estiva-app/platform'
import { RELAY_URL } from '../config'

/** The relay's NIP-11 document, which needs no sign-in; `null` in a build with no relay. */
export async function relayInfo(): Promise<unknown> {
  if (!RELAY_URL) return null
  // A wait on the relay in the page-open timing, until its answer is read.
  const waited = waitingOn('relay')
  try {
    const res = await fetch(RELAY_URL, { headers: { accept: 'application/nostr+json' } })
    if (!res.ok) throw new Error(`relay information failed: ${res.status}`)
    return await res.json()
  } finally {
    waited()
  }
}
