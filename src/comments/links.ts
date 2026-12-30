/**
 * What an app link names — SPEC §7.7 — for the chip a pasted link becomes, the
 * card under a comment, the live part of a block link, the `a`, `q` and `part`
 * tags a send or an edit carries, and where a card written as a URL opens:
 * interop's one link reader, which Peek, Ship and the agent read through too
 * (PEEKM-7), with Leaf's relay and the manifests it already holds.
 *
 * One for the tab: somebody else signing in reloads the page (`followOtherTabs`),
 * so it is one per signed-in viewer.
 *
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/an-edit-says-what-the-message-links-now.md
 */
import { useMemo, useSyncExternalStore } from 'react'
import { linkReader, MAX_LINKS_ASKED, readAllManifests } from '@estiva-app/interop'
import type { LinkResolver } from '@estiva-app/protocol'
import { query } from '../relay/bridge'
import { fromCopy } from '../relay/copyReads'
import { onAppsChanged } from '../relay/followApps'
import { declaredManifests } from '../relay/manifests'
import { referenceOfValue } from './commentBody'

/** The tab's link reader. An empty manifest read is asked again, by `declaredManifests` and by the reader (interop 0.69). */
export const links = linkReader({ query, manifests: declaredManifests })

/**
 * The same reader over the copy on this device (LEAFO-5): what a link in a comment names until the relay has answered, so
 * a card shown before is a card at once and not its address first; a page's text the same (LEAFO-7). Only for drawing,
 * never for what a send carries.
 */
const copiedLinks = linkReader({ query: fromCopy.query, manifests: () => readAllManifests(fromCopy.query, fromCopy.manifests), retries: 0 })

// An app changed (ANE-4): the links it reads differently are asked again, each drawn as it was until then.
onAppsChanged((manifests) => {
  links.askAgain(manifests)
  copiedLinks.askAgain(manifests)
})

/** Ask what the links a comment names are, for {@link useKnownLinks}. A failed ask leaves them plain links. */
export function askLinks(urls: readonly string[]): void {
  const first = urls.slice(0, MAX_LINKS_ASKED)
  void links.ask(first).catch(() => {})
  void copiedLinks.ask(first.filter((url) => !links.answered(url))).catch(() => {})
}

/** The chip a pasted app URL becomes (`LinkChips`' `referenceOf`): its file's, a block link's too. Leaf draws files, not another app's messages. */
export function linkReferenceOf(url: string): string | undefined {
  const value = links.known(url)
  return value ? referenceOfValue(value) : undefined
}

/**
 * {@link linkReferenceOf} for a page's text, from the copy when the relay has not answered yet (LEAFO-7): waiting for the
 * relay kept each pasted link its address for two seconds of a reopen, and its card's own reads behind that. The kit never
 * looks at a chip again once it names a file: one whose file the relay does not give draws as its URL (`linkStateOf`). A
 * save writes the chip as the URL the page holds, never as what it names here.
 */
export function pageReferenceOf(url: string): string | undefined {
  if (links.answered(url)) return linkReferenceOf(url)
  const value = copiedLinks.known(url)
  return value ? referenceOfValue(value) : undefined
}

/** Ask what the links in a page's text are, of the copy and the relay both. Ends when the relay has answered. */
export function askPageLinks(urls: readonly string[]): Promise<void> {
  void copiedLinks.ask(urls).catch(() => {})
  return links.ask(urls)
}

/** Told when the copy has said what a link names. */
export const onCopiedLinks = copiedLinks.changed

/**
 * {@link links}' `knownIn` for one comment's `tags`, as a new function each time an answer comes back: a component that
 * draws from it draws again as each lands. By its own tags, a removed app's link keeps its chip (fb6e45f8).
 */
export function useKnownLinks(tags: readonly (readonly string[])[]): LinkResolver {
  const count = useSyncExternalStore(links.changed, links.version)
  const held = useSyncExternalStore(copiedLinks.changed, copiedLinks.version)
  return useMemo(() => {
    const [now, before] = [links.knownIn(tags), copiedLinks.knownIn(tags)]
    // The counts are what these answer from: a new function each time either moves.
    return count + held >= 0 ? (url) => (links.answered(url) ? now(url) : before(url)) : now
  }, [count, held, tags])
}
