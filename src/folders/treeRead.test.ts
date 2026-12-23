import { BLOCK_DOCUMENT_FORMAT, filesOf } from '@estiva-app/interop'
import { withAddedApps } from '../test/addedApps'
import { FILE_KINDS, type SignedEvent as NostrEvent } from '@estiva-app/protocol'
import { beforeEach, describe, expect, it, vi } from 'vitest'

/*
  The tree's read of a team (ISS-6, ALL-8): every file, another app's project and Leaf's own page alike, costs its
  current values by the relay's list read, its text left unread — a page clicked in the tree reads it again by its
  address.
*/
vi.mock('../relay/bridge', () => ({ viewerPubkey: () => 'a'.repeat(64), query: async () => [], publish: async () => ({ ok: true }), queryTimes: vi.fn() }))

import * as workspace from './workspace'
import { isListed, rowOf } from './tree'

// Read by a path the bundler leaves alone, so the test loads on code with no row-only mark and fails on what it reads.
const ROW_ONLY = '../relay/rowOnly'
const rows: { isRowOnly?: (file: unknown) => boolean } = await import(/* @vite-ignore */ ROW_ONLY).catch(() => ({}))

const KEEPER = 'a'.repeat(64)
const RELAY = 'f'.repeat(64)
const TEAM = '11111111-0000-4000-8000-000000000001'
let seq = 0
const event = (partial: Partial<NostrEvent>): NostrEvent => ({
  id: String(++seq).padStart(64, '0'),
  sig: '',
  pubkey: KEEPER,
  created_at: 1_700_000_000 + seq,
  tags: [],
  content: '',
  kind: 1,
  ...partial,
})
const addressOf = (e: NostrEvent) => `${e.kind}:${e.pubkey}:${e.tags.find((t: string[]) => t[0] === 'd')![1]}`
type Filter = { kinds?: number[]; authors?: string[]; [key: string]: unknown }

const card = { widget: 'card', slots: { title: { tag: 'title' }, body: { fold: 'description', tag: 'description' } } }
const manifest = event({
  kind: 31990,
  tags: [['d', 'apps'], ['k', '30842'], ['k', '30850']],
  content: JSON.stringify({
    name: 'Apps',
    records: { changeKind: 1851, targetTag: 'a', fieldTag: 'field', valueTag: 'value', order: ['ts', 'created_at', 'id'], rule: 'last-write-wins-per-field' },
    projections: { 30842: card, 30850: card },
    // A project's text is shared, as Ship shares it: the tree lists another app's file only when it is.
    actions: [
      {
        id: 'edit-description',
        label: 'Edit',
        appliesTo: ['30850'],
        emits: { kind: 1851, field: 'description' },
        input: { type: 'string', format: BLOCK_DOCUMENT_FORMAT },
      },
    ],
  }),
})
const team = event({ kind: 39000, pubkey: RELAY, tags: [['d', TEAM], ['name', 'Team']] })
const page = event({ kind: 30842, tags: [['d', '22222222-0000-4000-8000-000000000001'], ['title', 'Notes'], ['description', 'First words'], ['h', TEAM]] })
const project = event({ kind: 30850, tags: [['d', '22222222-0000-4000-8000-000000000002'], ['title', 'Season plan'], ['description', 'First words'], ['h', TEAM]] })
const changed = (file: NostrEvent) =>
  event({ kind: 1851, tags: [['a', addressOf(file)], ['field', 'description'], ['value', 'Newer words'], ['h', TEAM]] })
// An Artifact and a signal: two named types every app reads built in, which no listing above claims.
const artifact = event({
  kind: 30852,
  pubkey: 'b'.repeat(64),
  tags: [['d', '22222222-0000-4000-8000-000000000003'], ['k', 'osnova.artifact'], ['set', 'title', 'UX review'], ['h', TEAM]],
})
const signal = event({
  kind: 30852,
  pubkey: 'b'.repeat(64),
  tags: [['d', '22222222-0000-4000-8000-000000000004'], ['k', 'osnova.highlight'], ['set', 'title', 'Drop the role picker'], ['h', TEAM]],
})
const events = [...withAddedApps([manifest]), team, page, project, changed(page), changed(project), artifact, signal]

const matches = (e: NostrEvent, f: Filter) => {
  if (f.kinds && !f.kinds.includes(e.kind)) return false
  if (f.authors && !f.authors.includes(e.pubkey)) return false
  for (const [key, want] of Object.entries(f)) {
    if (!key.startsWith('#')) continue
    const held = e.tags.filter((t: string[]) => t[0] === key.slice(1)).map((t: string[]) => t[1])
    if (!(want as string[]).some((v) => held.includes(v))) return false
  }
  return true
}
/** The relay, with its list read (§6.13): `fields` filters answer their first records and each field's current change. */
const asked: Filter[] = []
async function relay(filters: Filter[]): Promise<NostrEvent[]> {
  asked.push(...filters)
  const byFields = filters.filter((f) => 'fields' in f)
  const plain = (fs: Filter[]) => events.filter((e) => fs.some((f) => matches(e, f)))
  if (byFields.length === 0) return plain(filters)
  if (byFields.length !== filters.length) throw new Error('fields: every filter must ask for "fields"')
  if (byFields.some((f) => f.kinds?.some((kind: number) => !FILE_KINDS.includes(kind)))) throw new Error('fields: kinds must be file kinds')
  const roots = plain(byFields)
  return [...roots, ...filesOf(events).filter((file) => roots.includes(file.root)).flatMap((file) => file.events.slice(1))]
}

beforeEach(() => {
  asked.length = 0
})

describe("the tree's read of a team (ISS-6, ALL-8)", () => {
  it('reads a project and a Leaf page by the list read, each for its row only, so no old save of a page is read', async () => {
    const contents = await workspace.readFolder(TEAM, relay)
    const file = (title: string) => contents.files.find((f) => f.slots.title?.value === title)!
    // Each row costs its current values; its page reads it again by its address, with its current text (ALL-4).
    expect(asked.some((f) => 'fields' in f && f.kinds?.includes(30850))).toBe(true)
    expect(asked.some((f) => 'fields' in f && f.kinds?.includes(30842))).toBe(true)
    expect(asked.some((f) => !('fields' in f) && ((f['#a'] as string[] | undefined) ?? []).some((a) => a.startsWith('30842:')))).toBe(false)
    expect(rows.isRowOnly?.(file('Season plan'))).toBe(true)
    expect(rows.isRowOnly?.(file('Notes'))).toBe(true)
    // Its text unread, the tree still lists each.
    expect(isListed(file('Season plan'))).toBe(true)
    expect(isListed(file('Notes'))).toBe(true)
  })

  it('lists an Artifact beside the pages, with its own icon and no type chip, and leaves a signal out', async () => {
    // The team's state lists its files (SPEC §5.2), as every team's on production does.
    const state = event({ kind: 30890, pubkey: RELAY, tags: [['d', TEAM], ...[page, artifact, signal].map((e) => ['a', addressOf(e)])] })
    events.push(state)
    const contents = await workspace.readFolder(TEAM, relay).finally(() => events.splice(events.indexOf(state), 1))
    const listed = contents.files.filter(isListed)
    const review = listed.find((f) => f.slots.title?.value === 'UX review')
    expect(review).toBeDefined()
    const row = rowOf(review!)
    expect(row.label).toBe('UX review')
    expect((row.icon as { props: { kind: string } }).props.kind).toBe('artifact')
    expect(row.hint).toBeUndefined()
    expect(listed.some((f) => f.slots.title?.value === 'Drop the role picker')).toBe(false)
  })
})
