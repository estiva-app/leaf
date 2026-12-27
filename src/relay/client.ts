import { KIND } from '@estiva-app/protocol'
import { browserOnlineSource, createLiveClientHolder, type LiveClient } from '@estiva-app/platform'
import { currentToken, heldToken, renew } from '../auth/estivaId'
import { signOnDevice } from '../auth/deviceKeys'
import { ID_CONFIG, RELAY_URL } from '../config'

/**
 * The event kinds that are Leaf's own: documents (`kind:30842`, the file type
 * Leaf owns through its manifest — never a topic's `30840`), the Folder command
 * that lists one, a change to a document's title or text, a comment on it, a
 * deletion, resolving a comment's thread (`9101`, as Peek does), and your mute
 * list (`30078`, `estiva:muted:v1`), which Explore topics' Join takes a topic
 * off (TOPI-4; estiva-id#96 grants it). Ship reads seven of its own, Peek its
 * own. Each one here is in Leaf's ceiling in the Estiva ID seed too, or its
 * first save is refused at /sign.
 */
export const KINDS: number[] = [KIND.DOCUMENT, 1852, 1851, 1111, 5, 9101, 30078]

/**
 * The tab's one relay client. `@estiva-app/platform` hands out a holder and
 * keeps nothing, so this line is where "one connection per tab" lives. The relay
 * signs a connection in once and caps subscriptions per connection, so a
 * connection per component is wrong, not only wasteful; React's StrictMode,
 * which mounts everything twice, is what would show it.
 *
 * Peek and Ship hold theirs the same way. Everything the client needs is handed
 * in and nothing here reads the app's own data, so it could move into
 * `@estiva-app/platform` as it is, if that is ever worth doing.
 */
const holder = createLiveClientHolder()

/**
 * The client, or `null` when this build cannot have one: no relay is set, or
 * there is no sign-in. The relay refuses anything before sign-in, so a socket
 * without it would only connect, be refused and retry.
 */
export function relayClient(): LiveClient | null {
  const base = ID_CONFIG?.base
  if (!RELAY_URL || !base) return null
  return holder.get({
    relayUrl: RELAY_URL,
    // Read on every connect, never kept: a token kept from the first connect
    // outlives a silent renewal as a dead one, and the next reconnect fails.
    // While a renewal is out the held one names the person, and the signature waits for the new one: a page opened from
    // the copy connects as soon as it can (LEAFO-6).
    getCredential: () => {
      const token = heldToken()
      return token ? { accessToken: token.accessToken, pubkey: token.pubkey } : null
    },
    // The socket's sign-in, signed on the person's device, else by Estiva ID's
    // `/sign` (PEEKS-7). `expectedPubkey` is a check, not a request: an event
    // authored by anybody else is refused either way. Always pass it.
    sign: async (unsigned, token, expectedPubkey) => {
      const now = currentToken() ? token : ((await renew()) ?? token)
      // Refused: the sign-in is over in this tab, and nothing more is signed with it.
      if (!heldToken()) throw new Error('The sign-in ended.')
      return signOnDevice(unsigned, now, expectedPubkey)
    },
    online: typeof window === 'undefined' ? undefined : browserOnlineSource(window),
    // Names this app in the relay's own logs.
    subscriptionPrefix: 'leaf-',
    log: (message, detail) => console.debug('[relay]', message, detail ?? ''),
  })
}
