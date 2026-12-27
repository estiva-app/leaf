/**
 * What `/<word>/<ref>` on Leaf's host names, and which word a file is drawn
 * at: RFC 0.5 §7.7, Ship's `lib/handoff.ts` and `lib/typeWords.ts` (PRO-22)
 * with Leaf's relay.
 *
 * The path names the file and the host names the perspective: Ship's address
 * for an issue, with Leaf's host in front, is that issue, and Leaf draws it as
 * a page or, for a file it has no page for, hands off to its own app. Which
 * kind a word is, Leaf does not know: it is the `<type>` segment of a `urls`
 * shape some manifest publishes. Leaf's code holds no table of other apps'
 * words.
 *
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-files-path-is-the-same-on-every-apps-host.md
 */
import { blockUrlOf, eventIdFromRef, identifierFromRef, matchObjectUrl, openFile, urlPatternsOf, type ForeignObject, type QueryFn } from '@estiva-app/interop'
import { decodeNaddr, encodeNaddr, FILE_KINDS, KIND, type SignedEvent } from '@estiva-app/protocol'
import { query } from './relay/bridge'
import { declaredManifests } from './relay/manifests'
import { isOtherAppsWord } from './route'
import { isInside, isPrivateTeam } from './insideLinks'

/** A published `kind:31990`, as far as words are concerned. */
export interface Manifest {
  tags: string[][]
}

interface FileShape {
  word: string
  kind: number
  pattern: string
}

/** How a path's file is looked for: by `#d` under some kinds, or by event id. */
export interface FileLookup {
  by: 'd' | 'id'
  identifier: string
  kinds: number[]
}

/** The `<type>` word of a `urls` pattern: `issue` out of `https://ship…/issue/<slug>-<d>`, `#/` routes included. */
function typeWordOf(pattern: string): string | null {
  const path = pattern.replace(/^[a-z]+:\/\/[^/?#]+/i, '').replace(/^\/?#/, '')
  const word = path.split(/[/?]/).filter(Boolean)[0]
  return word && !word.includes('<') ? word : null
}

/** The kinds a manifest handles by number (`k`), for ⌘K's "Opens in". A type named by a word is not among them: a shape's `handles` has those. */
export function handledKinds(manifest: Manifest): number[] {
  return manifest.tags.filter((t) => t[0] === 'k').map((t) => Number(t[1])).filter(Number.isInteger)
}

/** A manifest's file shapes: those whose path carries the identity, not a thread inside a file. */
function fileShapesOf(manifest: Manifest): FileShape[] {
  return urlPatternsOf(manifest).flatMap((p) => {
    const [path, query = ''] = p.pattern.split('?')
    const word = typeWordOf(p.pattern)
    if (!word || !/<(d|id)>/.test(path) || /<[a-z]+>/.test(query)) return []
    return (p.kind !== undefined ? [p.kind] : (p.handles ?? [])).map((kind) => ({ word, kind, pattern: p.pattern }))
  })
}

/** `https://host` off a `urls` pattern, or null for one with no origin. */
function originOf(pattern: string): string | null {
  return /^https?:\/\/[^/?#]+/i.exec(pattern)?.[0] ?? null
}

/**
 * What `/<word>/<ref>` names, matched with the interop grammar on each
 * manifest's own host (rule 5), so the slug and the uuid tail read as every
 * consumer reads them. A word nobody declares falls back to every kind a
 * manifest declares a `<d>` shape for and every file kind (rule 4), so a
 * removed app's link still finds its file (fb6e45f8); never a bare `#d`.
 */
export function lookupFor(word: string, ref: string, manifests: readonly Manifest[]): FileLookup | null {
  const path = `/${word}/${ref}`
  let found: FileLookup | null = null
  for (const manifest of manifests) {
    const patterns = urlPatternsOf(manifest)
    const origins = new Set(patterns.map((p) => originOf(p.pattern)).filter((o): o is string => !!o))
    for (const origin of origins) {
      const hit = matchObjectUrl(`${origin}${path}`, patterns)
      if (!hit || hit.within) continue
      if (found && (found.by !== hit.by || found.identifier !== hit.identifier)) continue
      found ??= { by: hit.by, identifier: hit.identifier, kinds: [] }
      if (hit.by === 'd') found.kinds.push(...(hit.kinds ?? (hit.kind !== undefined ? [hit.kind] : (hit.asks ?? []))))
    }
  }
  if (found) return { ...found, kinds: [...new Set(found.kinds)] }

  const d = identifierFromRef(ref)
  if (d) {
    const kinds = manifests.flatMap((manifest) => fileShapesOf(manifest).filter((s) => s.pattern.split('?')[0].includes('<d>')).map((s) => s.kind))
    return { by: 'd', identifier: d, kinds: [...new Set([...kinds, ...FILE_KINDS])] }
  }
  const id = eventIdFromRef(ref)
  return id ? { by: 'id', identifier: id, kinds: [] } : null
}

/**
 * The address `/<word>/<ref>` names, or null when it names no file Leaf can
 * open. **One author** holds the `d`: the query asks for one more than one
 * author can hold, and a `d` two authors hold names nothing, so somebody
 * publishing the same `(kind, d)` cannot put their file at another's address.
 * A message (`<id>`) is no file.
 */
export async function addressOfPath(word: string, ref: string): Promise<string | null> {
  const lookup = lookupFor(word, ref, await declaredManifests())
  if (!lookup || lookup.by !== 'd' || lookup.kinds.length === 0) return null
  return oneFileOf(await query([{ kinds: lookup.kinds, '#d': [lookup.identifier], limit: lookup.kinds.length + 1 }]), lookup.identifier, query)
}

/** Ship's project: the one file kind that takes no other form (§6.15). */
const PROJECT_KIND = 30850

/**
 * The address of the one file these records of a `d` are, or null when they name no one file: two authors hold it, or
 * kinds a file never changes between. One author's file that changed its form (a To-do that became an issue) holds its
 * `d` under both kinds, and is what it is now (§6.15).
 */
async function oneFileOf(found: readonly SignedEvent[], d: string, read: QueryFn): Promise<string | null> {
  const [first] = found
  if (!first || found.some((held) => held.pubkey !== first.pubkey)) return null
  if (found.every((held) => held.kind === first.kind)) return `${first.kind}:${first.pubkey}:${d}`
  if (found.some((held) => !FILE_KINDS.includes(held.kind) || held.kind === PROJECT_KIND)) return null
  return (await openFile(read, { kind: first.kind, pubkey: first.pubkey, d }, { text: false }))?.address ?? null
}

/**
 * The address of the document a `/document/<slug>-<d>` link names when no listing holds it — an archived page, which
 * every listing drops (LED-4). One author holds the `d`, as {@link addressOfPath} asks.
 */
export async function documentAddressOf(d: string): Promise<string | null> {
  const found = await query([{ kinds: [KIND.DOCUMENT], '#d': [d], limit: 2 }])
  const authors = new Set(found.map((event) => event.pubkey))
  return authors.size === 1 ? `${KIND.DOCUMENT}:${[...authors][0]}:${d}` : null
}

/** The `d` an `/o/` link names; null for one that does not read as an address. */
export function dOfNaddr(naddr: string): string | null {
  try {
    return decodeNaddr(naddr).identifier
  } catch {
    return null
  }
}

/** The `naddr` of an address `<kind>:<pubkey>:<d>`: what `/o/` knows a file by. */
export function naddrOf(address: string): string {
  const [kind, pubkey, ...d] = address.split(':')
  return encodeNaddr({ kind: Number(kind), pubkey, identifier: d.join(':'), relays: [] })
}

/** The manifest whose NIP-89 `web` template made `url`: the app the file's "Open in" goes to (Ship's `manifestOfLink`). */
function manifestOfLink<M extends Manifest>(url: string, manifests: readonly M[]): M | undefined {
  return manifests.find((m) =>
    m.tags.some((t) => {
      if (t[0] !== 'web' || !t[1]?.includes('<bech32>')) return false
      const [before, after] = t[1].split('<bech32>')
      return url.startsWith(before) && url.endsWith(after) && url.length > before.length + after.length
    }),
  )
}

/**
 * Leaf's link to one block of another app's file (LTX-6): the block shape its
 * own app declares for its kind (Ship's `/issue/<slug>-<d>#block-<block>`),
 * with Leaf's host in front, so every reader takes it as that block and Leaf
 * opens it there. The owner is the manifest the file's "Open in" link came
 * from, so no other relay member's 31990 chooses the shape. Undefined when that app declares no block shape
 * for the kind (Peek's topics): there is then no link to copy.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-files-path-is-the-same-on-every-apps-host.md
 */
export function ownerBlockLinker(
  file: Pick<ForeignObject, 'kind' | 'address' | 'openUrl' | 'scopedTo'>,
  manifests: readonly Manifest[],
  origin: string = window.location.origin,
): ((block: string, title?: string) => string | undefined) | undefined {
  const address = file.address
  const owner = address && file.openUrl ? manifestOfLink(file.openUrl, manifests) : undefined
  if (!address || !owner) return undefined
  const here = origin.replace(/\/+$/, '')
  /*
    Only a word Leaf's own route reads back as another app's: a manifest anyone may publish could otherwise name
    `document` (Leaf's page route, so every such link reads as not found) or `\evil.example`, which the URL parser
    takes for another origin.
  */
  const shapes = urlPatternsOf(owner).flatMap((p) => {
    const at = originOf(p.pattern)
    const word = typeWordOf(p.pattern)
    return at && word && isOtherAppsWord(word) && p.kind === file.kind && p.pattern.includes('#block-<block>') ? [{ ...p, pattern: here + p.pattern.slice(at.length) }] : []
  })
  if (!shapes.length) return undefined
  const d = address.split(':').slice(2).join(':')
  // Inside a private team, no title (PRI-5, SPEC §7.7); asked when the link is made, as the team's listing may land later.
  return (block, title) => blockUrlOf(shapes, { kind: file.kind, d, title, block, inside: isPrivateTeam(file.scopedTo) || isInside(address) })
}
