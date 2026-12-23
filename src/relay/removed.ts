import { useSyncExternalStore } from 'react'

/**
 * Whether the relay last answered this tab that its reader is no longer a member of the workspace: what a screen holds
 * of it is not drawn from then on (LFB-39). Any read answered since ends it, so a person added back sees it again.
 * Apart from the bridge, so a test that stands in for the bridge still draws a screen that asks.
 *
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/someone-you-remove-loses-access-at-once.md
 */
let removed = false
let removedAt = 0
const listeners = new Set<() => void>()

function say(next: boolean): void {
  if (removed === next) return
  removed = next
  for (const listener of listeners) listener()
}

/** A read asked at `askedAt` was answered: the reader is a member, unless a read refused since then says otherwise. */
export function heardMember(askedAt: number): void {
  if (askedAt > removedAt) say(false)
}

/** A read failed with `reason`: only the relay's own `relay_membership_required` says the reader was removed. */
export function heardReadRefused(reason: string): void {
  if (!/membership[_ -]required/i.test(reason)) return
  removedAt = Date.now()
  say(true)
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

/** Told when the relay says the reader was removed. */
export const onRemoved = (listener: () => void): (() => void) => subscribe(() => removed && listener())

/** Whether the reader was removed, for a screen that holds what it read before. */
export const useRemoved = (): boolean => useSyncExternalStore(subscribe, () => removed)
