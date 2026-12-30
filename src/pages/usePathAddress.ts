import { useCallback, useEffect, useState } from 'react'
import type { ForeignObject } from '@estiva-app/interop'
import { addressOfPath, documentAddressOf, ownerBlockLinker } from '../fileAddress'
import { useAppsVersion } from '../relay/followApps'
import { declaredManifests } from '../relay/manifests'
import { answeredAgain } from '../relay/readsWaiting'
import { routeOf } from '../route'

/** Paths already known to name an address: the one Leaf just put in the address bar opens without a second read. */
const known = new Map<string, string>()

/**
 * Say that `path` (`/<word>/<ref>`) names `address`, before going there. A document's own link is known by its `d`,
 * as its route reads it, whatever slug is in front: a page read by its address gets its link before the tree lists
 * it, and must not be read again on arriving there (APP-3).
 */
export function rememberPath(path: string, address: string): void {
  const route = routeOf(path)
  known.set(route.page === 'document' ? `/document/${route.d}` : path, address)
}

/**
 * The address another app's path names (`/issue/<slug>-<d>` on Leaf's host), read once per path; `path` is null on
 * any other route. A path that names nothing, or a read that failed, is `address: null` once it is done. Leaf's own
 * `/document/<d>` is read by its `d`: a page no listing holds, such as an archived one (LED-4).
 */
export function usePathAddress(path: { word: string; ref: string } | null): {
  address: string | null
  loading: boolean
  /** Why the read gave up (busy past the wait, no network), apart from a path that names nothing (SHIPP-7). */
  failed?: { reason: unknown }
  /** Read it again, the failed page's Try again. */
  retry: () => void
} {
  const word = path?.word
  const ref = path?.ref
  const key = word && ref ? `/${word}/${ref}` : null
  const [read, setRead] = useState<{ key: string; tries: number; address: string | null; failed?: { reason: unknown } } | null>(null)
  const [tries, setTries] = useState(0)
  const retry = useCallback(() => setTries((n) => n + 1), [])
  useEffect(() => {
    if (!word || !ref) return
    const at = `/${word}/${ref}`
    if (known.has(at)) return
    let live = true
    answeredAgain()
    void (word === 'document' ? documentAddressOf(ref) : addressOfPath(word, ref)).then(
      (address) => {
        if (address) known.set(at, address)
        if (live) setRead({ key: at, tries, address })
      },
      (reason: unknown) => {
        if (live) setRead({ key: at, tries, address: null, failed: { reason } })
      },
    )
    return () => {
      live = false
    }
  }, [word, ref, tries])
  if (!key) return { address: null, loading: false, retry }
  const remembered = known.get(key)
  if (remembered) return { address: remembered, loading: false, retry }
  if (read?.key !== key || read.tries !== tries) return { address: null, loading: true, retry }
  return read.failed ? { address: null, loading: false, failed: read.failed, retry } : { address: read.address, loading: false, retry }
}

/**
 * Leaf's link to a block of another app's file (`ownerBlockLinker`), once the
 * manifests are read; undefined until then and when its app declares none.
 * `origin` puts another host in front: the file's own app's, for a part that
 * opens there. Read again only when the file is another one, not on each live
 * save of it.
 */
export function useOwnerBlockLinker(file: Pick<ForeignObject, 'kind' | 'address' | 'openUrl'> | null, origin?: string): ReturnType<typeof ownerBlockLinker> {
  const kind = file?.kind
  const address = file?.address
  const openUrl = file?.openUrl
  const key = kind !== undefined && address && openUrl ? `${kind} ${address} ${openUrl} ${origin ?? ''}` : null
  const apps = useAppsVersion()
  const [found, setFound] = useState<{ key: string; linker: ReturnType<typeof ownerBlockLinker> } | null>(null)
  useEffect(() => {
    if (!key) return
    let live = true
    void declaredManifests()
      .then((manifests) => ownerBlockLinker({ kind: kind!, address, openUrl }, manifests, origin))
      .catch(() => undefined)
      .then((linker) => {
        if (live) setFound({ key, linker })
      })
    return () => {
      live = false
    }
  }, [key, kind, address, openUrl, origin, apps])
  return key && found?.key === key ? found.linker : undefined
}
