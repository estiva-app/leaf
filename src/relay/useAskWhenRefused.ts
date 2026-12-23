import { useEffect } from 'react'
import { query, viewerPubkey } from './bridge'
import { useRelayState } from './useRelayState'

/**
 * One small read when the live connection gives up: the relay closes it on a person it removed and refuses each new
 * one, and says so in words the connection does not pass on. The read's own answer tells a removal
 * (`relay/removed.ts`) from an outage, so a tab nobody touches drops what it holds too (LFB-39).
 *
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/someone-you-remove-loses-access-at-once.md
 */
export function useAskWhenRefused(signedIn: boolean): void {
  const state = useRelayState()
  useEffect(() => {
    const me = viewerPubkey()
    if (signedIn && state === 'failed' && me) void query([{ kinds: [0], authors: [me], limit: 1 }]).catch(() => undefined)
  }, [signedIn, state])
}
