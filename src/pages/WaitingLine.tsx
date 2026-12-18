import { WAITING_LINE } from '@estiva-app/conversation'
import { Banner } from '@estiva-app/ui'
import { useSyncExternalStore } from 'react'
import { onReadsWaiting, readsWaiting } from '../relay/readsWaiting'

/** "Wait a moment…" above a page still `loading`, while one of the tab's reads waits for the relay or the signer (LFB-23). */
export function WaitingLine({ loading }: { loading: boolean }) {
  const waiting = useSyncExternalStore(onReadsWaiting, readsWaiting)
  return loading && waiting ? <Banner tone="info">{WAITING_LINE}</Banner> : null
}
