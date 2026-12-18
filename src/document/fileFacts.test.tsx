import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { ForeignObject } from '@estiva-app/interop'
import type { SignedEvent } from '@estiva-app/protocol'
import { schnorr } from '@noble/curves/secp256k1'
import { sha256 } from '@noble/hashes/sha256'
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils'
// Loaded with the file, where no test's or hook's time runs: a cold load of this graph on a busy machine took over 5 s
// inside a test (NOA-4) and over 60 s inside a `beforeAll` (LFB-26).
import { useFileFacts } from './fileFacts'

/*
  A file Claude wrote has Claude's owner in its Members from the start, for whoever opens it (THEJ-2): the person the
  agent's profile names in a NIP-OA tag that person signed. The relay is stubbed at Leaf's one read; what is asserted
  is who the page lists. One tab opens a file by each of two agents, one with an owner on its profile and one without,
  and reads the workspace's profiles once for both, as a tab does.
*/
const OWNER_SECRET = hexToBytes('0f'.repeat(32))
const OWNER = bytesToHex(schnorr.getPublicKey(OWNER_SECRET))
const OWNED_AGENT = 'c'.repeat(64)
const LONE_AGENT = 'd'.repeat(64)
const FOLDER = 'b7c1e0a4-2f3d-4a86-9c15-8d0e6f2a4b91'

const agentProfile = (agent: string, owned: boolean): SignedEvent => ({
  id: agent.slice(0, 63) + '1',
  pubkey: agent,
  kind: 0,
  created_at: 1_760_000_000,
  tags: owned ? [['auth', OWNER, '', bytesToHex(schnorr.sign(sha256(utf8ToBytes(`nostr:agent-auth:${agent}:`)), OWNER_SECRET))]] : [],
  content: JSON.stringify({ name: 'Claude', bot: true }),
  sig: '',
})
const ownerProfile: SignedEvent = { id: '2'.repeat(64), pubkey: OWNER, kind: 0, created_at: 1_760_000_000, tags: [], content: '{"name":"Miky"}', sig: '' }

/** An entry as the agent published it: its root, asked for by id. */
function entryBy(agent: string, d: string): { entry: ForeignObject; root: SignedEvent } {
  const id = agent.slice(0, 63) + '3'
  return {
    entry: { address: `30852:${agent}:${d}`, eventId: id, folder: FOLDER } as ForeignObject,
    root: { id, pubkey: agent, kind: 30852, created_at: 1_760_000_100, tags: [['d', d], ['h', FOLDER]], content: '', sig: '' },
  }
}
const byOwned = entryBy(OWNED_AGENT, '7e0a00fb-fd88-413c-9d55-3c396a798f00')
const byLone = entryBy(LONE_AGENT, '5b2c41d8-0e6a-4f37-a1d9-2c84b7e9f310')

// The relay as Leaf reads it, signed in as a colleague (not the owner): every profile for `kinds: [0]`, a root by id.
vi.mock('../relay/bridge', () => ({
  viewerPubkey: () => 'a'.repeat(64),
  publish: async () => ({ ok: true }),
  query: async (filters: { kinds?: number[]; ids?: string[] }[]) => [
    ...(filters.some((f) => f.kinds?.includes(0)) ? [agentProfile(OWNED_AGENT, true), agentProfile(LONE_AGENT, false), ownerProfile] : []),
    ...[byOwned.root, byLone.root].filter((root) => filters.some((f) => f.ids?.includes(root.id))),
  ],
}))

/**
 * Who the page lists for `entry`, once its read is in. The stubbed reads answer within the same turn, so one turn of
 * the event loop inside `act` settles them and draws the answer, with no clock: a `waitFor` gives up after 1 s of real
 * time, however busy the machine is.
 */
async function members(entry: ForeignObject): Promise<string[]> {
  const view = renderHook(() => useFileFacts(entry))
  await act(async () => void (await new Promise((resolve) => setImmediate(resolve))))
  expect(view.result.current.members).toBeDefined()
  return [...(view.result.current.members?.keys() ?? [])].sort()
}

describe('a file an agent wrote lists the agent’s owner (THEJ-2)', () => {
  it('lists the person the agent’s profile names as owner, and never the agent, to a colleague opening it', async () => {
    expect(await members(byOwned.entry)).toEqual([OWNER])
  })

  it('an agent with no owner on its profile adds nobody, and is no member itself: it stands for nobody (NOA-7)', async () => {
    expect(await members(byLone.entry)).toEqual([])
  })
})
