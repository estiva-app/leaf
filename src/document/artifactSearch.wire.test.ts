import { afterEach, describe, expect, it, vi } from 'vitest'

/*
  ⌘K's file search as the relay hears it: the filters Leaf sends once the relay says (NIP-11 `file_search.types`) that
  it searches Artifacts by their words. Interop's own tests hold how the answer is read back.
*/
const sent = vi.hoisted(() => [] as Record<string, unknown>[])
vi.mock('../config', async (original) => ({ ...(await original<typeof import('../config')>()), RELAY_URL: 'https://relay.example' }))
vi.mock('../relay/bridge', () => ({
  query: vi.fn(async (filters: Record<string, unknown>[]) => (sent.push(...filters), [])),
  queryWithMatches: vi.fn(async (filters: Record<string, unknown>[]) => (sent.push(...filters), { events: [], matches: new Map() })),
  queryTimes: vi.fn(async () => new Map()),
  publish: vi.fn(),
  viewerPubkey: () => null,
}))

import { resetRelayReadsForTests } from '../relay/fileReads'
import { fileHits, subscribeFileHits } from './referencePicker'

afterEach(() => {
  vi.unstubAllGlobals()
  sent.length = 0
})

describe('⌘K finds an Artifact by the words on its page', () => {
  it('asks the relay for Artifacts by their type, beside signals, once the relay searches them', async () => {
    resetRelayReadsForTests()
    const nip11 = { file_search: { types: ['osnova.document', 'osnova.highlight', 'osnova.artifact'] } }
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(nip11), { status: 200 })))
    const answered = new Promise<void>((resolve) => subscribeFileHits(resolve))
    fileHits('role picker')
    await answered
    const named = sent.filter((f) => (f.kinds as number[] | undefined)?.includes(30852) && typeof f.search === 'string')
    expect(named.flatMap((f) => (f['#k'] as string[] | undefined) ?? [])).toEqual(expect.arrayContaining(['osnova.artifact', 'osnova.highlight']))
  })
})
