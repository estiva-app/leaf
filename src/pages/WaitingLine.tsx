import { WAITING_LINE } from '@estiva-app/conversation'
import { Banner } from '@estiva-app/ui'
import { useSyncExternalStore } from 'react'
import { onReadsWaiting, readsWaiting } from '../relay/readsWaiting'

/**
 * "Wait a moment…" above a page still `loading`, while one of the tab's reads waits for the relay or the signer
 * (LFB-23); and above what the copy on this device holds, while its own read has failed and is made `again`.
 */
export function WaitingLine({ loading, again = false }: { loading: boolean; again?: boolean }) {
  const waiting = useSyncExternalStore(onReadsWaiting, readsWaiting)
  return again || (loading && waiting) ? <Banner tone="info">{WAITING_LINE}</Banner> : null
}
