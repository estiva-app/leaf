/**
 * The workspace's apps, followed while Leaf is open (ANE-4; SPEC §2.1, §7): one that is added, removed or publishes its
 * manifest again is drawn as it is now, with no reload. One request on the tab's own connection, so an idle tab asks nothing.
 *
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/an-app-counts-only-once-the-workspace-adds-it.md
 */
import { followManifests, type ManifestFollower } from '@estiva-app/interop'
import { retryDelayMs } from '@estiva-app/platform'
import type { SignedEvent } from '@estiva-app/protocol'
import { useEffect, useRef, useSyncExternalStore } from 'react'
import { query } from './bridge'
import { relayClient } from './client'
import { fromCopy, listedFromCopy } from './copyReads'
import { projections, takeManifests, onManifestsRead } from './manifests'
import { readsAgain } from './readAgain'

const listeners = new Set<(manifests: readonly SignedEvent[]) => void>()
let version = 0

/** Called after each change, once every resolve answers from the manifests as they are now: `manifests`, empty when no app is left. */
export function onAppsChanged(listener: (manifests: readonly SignedEvent[]) => void): () => void {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

/** How many times the apps have changed since the tab opened: what was read while it was lower may be drawn as an app was before. */
export const appsVersion = () => version

/** The same, drawing again at each: a reason to read again what was drawn from them. */
export function useAppsVersion(): number {
  return useSyncExternalStore(onAppsChanged, appsVersion, appsVersion)
}

/** `read` again each time the apps change, and after a while when it failed on the way: what is shown stays until it answers. A refusal is not asked again. */
export function useReadOnAppsChanged(read: () => Promise<unknown>): void {
  const latest = useRef(read)
  useEffect(() => {
    latest.current = read
  }, [read])
  const apps = useAppsVersion()
  const seen = useRef(apps)
  useEffect(() => {
    // What is drawn first was read with the apps as they are.
    if (seen.current === apps) return
    let live = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const go = (failures: number) => {
      void latest.current().then(
        () => {
          if (live) seen.current = apps
        },
        (error: unknown) => {
          if (!live) return
          if (!readsAgain(error)) seen.current = apps
          else timer = setTimeout(() => go(failures + 1), retryDelayMs(failures + 1, error))
        },
      )
    }
    go(0)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [apps])
}

/** Follow the apps until the returned function is called. Once per tab, when somebody is signed in. */
export function followApps(): () => void {
  const client = relayClient()
  if (!client) return () => {}
  const follower: ManifestFollower = followManifests({
    subscribe: (filters, onEvent, options) => client.relay.subscribe(filters, onEvent, options),
    connected: () => client.state() === 'live',
    query,
    caches: [projections, fromCopy.manifests, listedFromCopy.manifests],
    changed: (manifests) => {
      takeManifests(manifests)
      version += 1
      for (const listener of [...listeners]) listener(manifests)
    },
  })
  const stopHearing = onManifestsRead(follower.heard)
  return () => {
    stopHearing()
    follower.stop()
  }
}
