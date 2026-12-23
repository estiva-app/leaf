import type { SignedEvent } from '@estiva-app/protocol'

/** The workspace's list (`kind:13534`) holding `keys` as its apps: a manifest counts only while its signer is on it (SPEC §2.1). */
export const addedApps = (...keys: string[]): SignedEvent => ({
  id: '13534'.padEnd(64, '0'), pubkey: 'f'.repeat(64), created_at: 1, kind: 13534, content: '', sig: '',
  tags: [...new Set(keys)].map((key) => ['member', key, 'app', 'service']),
})

/** `manifests` as a relay answers them, with the list that holds each one's key: a fake relay without the list has no app at all. */
export const withAddedApps = <M extends { pubkey: string }>(manifests: readonly M[]): (M | SignedEvent)[] => [...manifests, addedApps(...manifests.map((m) => m.pubkey))]
