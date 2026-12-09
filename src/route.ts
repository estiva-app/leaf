import { useSyncExternalStore } from 'react'
import { filePathOf, identifierFromRef, objectRef, type FileLinkWords } from '@estiva-app/interop'
import { linkWords } from './linkWords'
import { isInside, isPrivateTeam } from './insideLinks'

/**
 * Leaf's places: Home at `/`, a document at `/document/<slug>-<d>`, any
 * file by its `naddr` at `/o/<naddr>` (SPEC §7.7 rule 3), a topic at
 * `/topic/<slug>-<d>` and Explore topics at `/topics`. A document's link is
 * the shape Leaf's manifest declares in `urls` (SPEC §7.7), so every app reads
 * it as the page's chip and `#block-<id>` as one of its blocks; the word is
 * Miky's (the issue conversation, 2026-10-19). A file reached at `/o/` is
 * replaced by its own link once it is found. Leaf's old `/f/<naddr>` is read by
 * nothing (LIN-8): the stored ones were rewritten, and `f` is no longer a word
 * of Leaf's, so such a link names no file.
 *
 * Any other `/<word>/<ref>` is another app's address for a file, with Leaf's
 * host in front: `/issue/<slug>-<d>` is the Ship issue `ship.estiva.app` shows
 * at that path, and the manifests say what the word is (`fileAddress.ts`). Kept
 * to the History API: four routes need no router.
 *
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-files-path-is-the-same-on-every-apps-host.md
 */
export type Route =
  | { page: 'home' }
  | { page: 'file'; naddr: string }
  | { page: 'document'; d: string }
  | { page: 'path'; word: string; ref: string }
  | { page: 'topic'; d: string }
  | { page: 'topics' }

/** Where Explore topics opens (TOPI-4): the path Ship's Topics page is at. */
export const EXPLORE_TOPICS_PATH = '/topics'

/**
 * Leaf's own first segments, which are never another app's word. Not `topic`: it is Peek's word, which Leaf matches
 * first for its own topic page (LTN-3), and still the word another app's topic is drawn at here (`ownerPathOf`).
 */
const OWN = new Set(['o', 'document', 'new', 'app'])

/** Whether `word` can be another app's type word on Leaf's host: the grammar {@link routeOf} reads, and none of Leaf's own. */
export function isOtherAppsWord(word: string): boolean {
  return /^[a-z][a-z0-9-]*$/.test(word) && !OWN.has(word)
}

/** The place a path names. Anything Leaf does not know is Home. */
export function routeOf(pathname: string): Route {
  // `/o/` is the `naddr` form every app answers.
  const file = /^\/o\/([a-z0-9]+)\/?$/.exec(pathname)
  if (file) return { page: 'file', naddr: file[1] }
  // The slug is decoration and may be stale after a rename: only the `d` names the page (SPEC §7.7).
  const document = /^\/document\/([^/]+)\/?$/.exec(pathname)
  const d = document ? identifierFromRef(decodeRef(document[1])) : null
  if (d) return { page: 'document', d }
  // A topic has a page of its own here (LTN-3), at the path Peek and Ship show it at, read by its `d` as a document is.
  const topic = /^\/topic\/([^/]+)\/?$/.exec(pathname)
  const topicD = topic ? identifierFromRef(decodeRef(topic[1])) : null
  if (topicD) return { page: 'topic', d: topicD }
  if (/^\/topics\/?$/.test(pathname)) return { page: 'topics' }
  const other = /^\/([^/]+)\/([^/]+)\/?$/.exec(pathname)
  if (other && isOtherAppsWord(other[1])) return { page: 'path', word: other[1], ref: decodeRef(other[2]) }
  return { page: 'home' }
}

function decodeRef(ref: string): string {
  try {
    return decodeURIComponent(ref)
  } catch {
    return ref
  }
}

/** The path of a document's page: `/document/<slug>-<d>`, the slug from its title. */
export function documentPath(d: string, title?: string): string {
  // Inside a private team, no title (PRI-5, SPEC §7.7): `objectRef` takes none then.
  return `/document/${objectRef(d, isInside(d) ? undefined : title)}`
}

/** The `d` of an address `<kind>:<pubkey>:<d>`. */
export function dOf(address: string): string {
  return address.split(':').slice(2).join(':')
}

/**
 * Where a file opens in Leaf, and the path its link carries on any app's host (LIN-5): written by the shared writer,
 * interop's `filePathOf`, as Peek, Ship and the agent write it. A document at `/document/<slug>-<d>`, another app's file
 * at its own app's word, and a file whose kind has no word yet at its `/o/<naddr>`. `/` for an address no file can have
 * (an id that is not a random lowercase uuid, which the relay refuses): there is no link to write.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-files-id-is-a-random-uuid-the-same-rule-as-a-teams-id.md
 */
export function pagePath(file: { kind: number; address?: string; title?: string; scopedTo?: string }, words: FileLinkWords = linkWords()): string {
  // Inside a private team, no title (PRI-5, SPEC §7.7): its `h` when the file carries it, else what Leaf read of it.
  const inside = !!file.address && (isPrivateTeam(file.scopedTo) || isInside(file.address))
  return (file.address && filePathOf(file.address, words, file.title, { inside })) || '/'
}

/**
 * The link that opens New document on one Folder, by the Folder's id (its
 * channel uuid). What another app links to when it offers Leaf's New
 * document: Leaf writes the document, signing its own `kind:30842`, and the
 * app that offered it signs nothing (Miky, 2026-10-16).
 *
 * Not yet a published contract: how a manifest advertises an app's "New …"
 * and how its link names the Folder is still Miky's open question, and
 * nothing links here until it is answered. Change it freely until then.
 */
export function newDocumentPath(folder: string): string {
  return `/new?folder=${encodeURIComponent(folder)}`
}

/** The Folder a {@link newDocumentPath} link names, or null for any other place. */
export function newDocumentFolderOf(pathname: string, search: string): string | null {
  if (!/^\/new\/?$/.test(pathname)) return null
  const folder = new URLSearchParams(search).get('folder')?.trim()
  return folder ? folder : null
}

/**
 * A path Leaf may land on after sign-in: its own, never another origin's. The
 * stored `returnTo` is written from this tab's location, so anything else is
 * not one Leaf wrote. A control character is refused too: the URL parser
 * drops a tab or a newline, so `/\t/x` would read as `//x`.
 */
export function ownPath(returnTo: string | null | undefined): string | null {
  if (!returnTo || !returnTo.startsWith('/') || returnTo.startsWith('//') || returnTo.includes('\\')) return null
  for (const char of returnTo) if (char.charCodeAt(0) < 0x20 || char.charCodeAt(0) === 0x7f) return null
  return returnTo
}

const listeners = new Set<() => void>()
const openListeners = new Set<() => void>()
let openPath: string | undefined

/**
 * Calls back each time a person opens another page inside Leaf: a link, Back
 * or Forward to another path. Not a redirect in place ({@link replace}) or a
 * jump within the same page (`#block-…`). The page-open timer starts here.
 */
export function onOpen(listener: () => void): () => void {
  if (openPath === undefined) {
    openPath = window.location.pathname
    window.addEventListener('popstate', () => {
      if (window.location.pathname !== openPath) for (const open of openListeners) open()
      openPath = window.location.pathname
    })
  }
  openListeners.add(listener)
  return () => openListeners.delete(listener)
}

/**
 * A person moved to another view of the same page, with no change of address: another tab on Topics. Timed as an
 * open, as a link is, so a slow one says where its wait went.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-page-open-timing-also-carries-where-its-wait-went-and-a-move-inside-the-app-sends-it-too.md
 */
export function openedInPlace(): void {
  for (const open of openListeners) open()
}

/** Go to `href` without a reload: AppProvider's `navigate`, for every link the package draws. */
export function navigate(href: string): void {
  if (href === window.location.pathname) return
  const before = window.location.pathname
  window.history.pushState(null, '', href)
  if (openPath !== undefined) openPath = window.location.pathname
  if (window.location.pathname !== before) for (const open of openListeners) open()
  for (const listener of listeners) listener()
}

/** Be at `href` in place of where this tab is, so Back does not return to it: a link that has done its job. */
export function replace(href: string): void {
  window.history.replaceState(null, '', href)
  if (openPath !== undefined) openPath = window.location.pathname
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  window.addEventListener('popstate', listener)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('popstate', listener)
  }
}

/** The current path, kept current through {@link navigate} and Back/Forward. */
export function usePathname(): string {
  return useSyncExternalStore(subscribe, () => window.location.pathname)
}

/**
 * A file's page with its comments column shown: where a file's comment count opens, since Leaf shows a file's
 * conversation beside its page (widget review, item 25).
 */
export const COMMENTS_HASH = '#comments'

/** The current fragment, kept current through {@link navigate} and Back/Forward. */
export function useHash(): string {
  return useSyncExternalStore(subscribe, () => window.location.hash)
}
