import { renderHook, waitFor } from '@testing-library/react'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ForeignObject } from '@estiva-app/interop'
import type { SignedEvent } from '@estiva-app/protocol'
import { schnorr } from '@noble/curves/secp256k1'
import { sha256 } from '@noble/hashes/sha256'
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils'

/*
  A file Claude wrote has Claude's owner in its Members from the start, for whoever opens it (THEJ-2): the person the
  agent's profile names in a NIP-OA tag that person signed. The relay is stubbed at Leaf's one read; what is asserted
  is who the page lists.
*/
const OWNER_SECRET = hexToBytes('0f'.repeat(32))
const OWNER = bytesToHex(schnorr.getPublicKey(OWNER_SECRET))
const AGENT = 'c'.repeat(64)
const ENTRY = `30852:${AGENT}:7e0a00fb-fd88-413c-9d55-3c396a798f00`

const agentProfile = (owned: boolean): SignedEvent => ({
  id: '1'.repeat(64),
  pubkey: AGENT,
  kind: 0,
  created_at: 1_760_000_000,
  tags: owned ? [['auth', OWNER, '', bytesToHex(schnorr.sign(sha256(utf8ToBytes(`nostr:agent-auth:${AGENT}:`)), OWNER_SECRET))]] : [],
  content: JSON.stringify({ name: 'Claude', bot: true }),
  sig: '',
})
const ownerProfile: SignedEvent = { id: '2'.repeat(64), pubkey: OWNER, kind: 0, created_at: 1_760_000_000, tags: [], content: '{"name":"Miky"}', sig: '' }

/** The entry as Claude published it: its root, asked for by id. */
const root: SignedEvent = { id: '3'.repeat(64), pubkey: AGENT, kind: 30852, created_at: 1_760_000_100, tags: [['d', ENTRY.split(':')[2]], ['h', 'b7c1e0a4-2f3d-4a86-9c15-8d0e6f2a4b91']], content: '', sig: '' }

// The relay as Leaf reads it, signed in as a colleague (not the owner): every profile for `kinds: [0]`, the root by id.
const relay = vi.hoisted(() => ({ profiles: [] as unknown[], root: undefined as unknown }))
vi.mock('../relay/bridge', () => ({
  viewerPubkey: () => 'a'.repeat(64),
  publish: async () => ({ ok: true }),
  query: async (filters: { kinds?: number[]; ids?: string[] }[]) => [
    ...(filters.some((f) => f.kinds?.includes(0)) ? relay.profiles : []),
    ...(filters.some((f) => f.ids?.includes('3'.repeat(64))) ? [relay.root] : []),
  ],
}))

const entry = { address: ENTRY, eventId: '3'.repeat(64), folder: 'b7c1e0a4-2f3d-4a86-9c15-8d0e6f2a4b91' } as ForeignObject

/** Who a fresh page lists: each case opens a new tab, so the people read before it is not remembered. */
async function members(): Promise<string[]> {
  vi.resetModules()
  const { useFileFacts } = await import('./fileFacts')
  const view = renderHook(() => useFileFacts(entry))
  await waitFor(() => expect(view.result.current.members).toBeDefined())
  return [...(view.result.current.members?.keys() ?? [])].sort()
}

// Compile the module graph once, outside the tests: each case re-imports it fresh, and a first cold compile on a busy
// machine took over 5 s and timed the case out (NOA-4, 11 Dec). Re-importing after a reset only re-runs it.
beforeAll(() => import('./fileFacts'), 60_000)

beforeEach(() => {
  relay.profiles = []
  relay.root = root
})

describe('a file an agent wrote lists the agent’s owner (THEJ-2)', () => {
  it('lists the person the agent’s profile names as owner, and never the agent, to a colleague opening it', async () => {
    relay.profiles = [agentProfile(true), ownerProfile]
    expect(await members()).toEqual([OWNER])
  })

  it('an agent with no owner on its profile adds nobody, and is no member itself: it stands for nobody (NOA-7)', async () => {
    relay.profiles = [agentProfile(false), ownerProfile]
    expect(await members()).toEqual([])
  })
})
