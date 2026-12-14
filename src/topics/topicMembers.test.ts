/**
 * Who an initiative lists, read by the changes naming each person who has a profile (ALL-8): a person who joined is
 * listed, and a failed read of who has a profile fails the read, never answering "only you".
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-membership-change-names-the-person-it-is-about.md
 */
import type { SignedEvent } from '@estiva-app/protocol'
import { buildMembershipChange } from '@estiva-app/conversation'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { HQ, MIKY, relay, sign, topic } from './fixtures/topicsRelay'

const people = vi.hoisted(() => ({ fail: false }))
vi.mock('../relay/bridge', async () => {
  const { bridge } = await import('./fixtures/topicsRelay')
  return {
    ...bridge,
    queryAll: async (filters: { kinds?: number[] }[]) => {
      if (people.fail && filters.some((f) => f.kinds?.includes(0))) throw new Error('relay: 500')
      return bridge.queryAll(filters)
    },
  }
})

const { readTopicPlace, resetPeopleForTests } = await import('./topicMembers')

const ANA = 'd'.repeat(64)
const address = `30840:${MIKY}:3518cd7b-5b85-49e8-ba94-4aacacad2163`
const initiative = { address, folder: HQ }
const profile = (pubkey: string) => sign({ kind: 0, pubkey, created_at: 1_700_000_000, tags: [], content: '{"name":"Ana"}' }) as SignedEvent

beforeEach(() => {
  relay.reset()
  resetPeopleForTests()
  people.fail = false
})

describe('who an initiative lists', () => {
  it('lists a person who joined it, found among everyone with a profile', async () => {
    relay.held.push(profile(ANA), sign(buildMembershipChange(ANA, 1_700_000_500_000, { file: address, folder: HQ, person: ANA, member: true })) as SignedEvent)
    const { listed } = await readTopicPlace(initiative)
    expect(listed.map((one) => one.pubkey)).toContain(ANA)
  })

  it('fails when who has a profile cannot be read, rather than listing only you', async () => {
    relay.held.push(profile(ANA), sign(buildMembershipChange(ANA, 1_700_000_500_000, { file: address, folder: HQ, person: ANA, member: true })) as SignedEvent)
    people.fail = true
    await expect(readTopicPlace(initiative)).rejects.toThrow()
  })
})

describe('an initiative an agent made lists the agent’s owner (THEJ-2)', () => {
  /** The agent's profile as Estiva ID publishes it: `bot`, with its owner's NIP-OA tag signed by `ownerSecret`, or none. */
  async function agentWith(owner: boolean) {
    const { schnorr } = await import('@noble/curves/secp256k1')
    const { sha256 } = await import('@noble/hashes/sha256')
    const { bytesToHex, hexToBytes, utf8ToBytes } = await import('@noble/hashes/utils')
    const ownerSecret = hexToBytes('0f'.repeat(32))
    const ownerKey = bytesToHex(schnorr.getPublicKey(ownerSecret))
    const agent = 'c'.repeat(64)
    const tags = owner ? [['auth', ownerKey, '', bytesToHex(schnorr.sign(sha256(utf8ToBytes(`nostr:agent-auth:${agent}:`)), ownerSecret))]] : []
    const made = topic(agent, 'Made by Claude', [])
    relay.held.push(profile(ownerKey), sign({ kind: 0, pubkey: agent, created_at: 1_700_000_000, tags, content: '{"name":"Claude","bot":true}' }) as SignedEvent)
    return { ownerKey, made }
  }

  it('lists the person the agent’s profile names as owner', async () => {
    const { ownerKey, made } = await agentWith(true)
    const { listed } = await readTopicPlace({ address: made, folder: HQ })
    expect(listed.map((one) => one.pubkey)).toContain(ownerKey)
  })

  it('an agent with no owner on its profile adds nobody, and is not listed itself: it stands for nobody (NOA-7)', async () => {
    const { ownerKey, made } = await agentWith(false)
    const { listed } = await readTopicPlace({ address: made, folder: HQ })
    expect(listed.map((one) => one.pubkey)).not.toContain(ownerKey)
    expect(listed.map((one) => one.pubkey)).not.toContain('c'.repeat(64))
  })

  it('an owner taken off the agent’s newer profile is no longer listed', async () => {
    const { ownerKey, made } = await agentWith(true)
    relay.held.push(sign({ kind: 0, pubkey: 'c'.repeat(64), created_at: 1_700_000_100, tags: [], content: '{"name":"Claude","bot":true}' }) as SignedEvent)
    const { listed } = await readTopicPlace({ address: made, folder: HQ })
    expect(listed.map((one) => one.pubkey)).not.toContain(ownerKey)
  })
})

describe('a private team’s Everyone topic lists the team’s members among its people (PRI-13)', () => {
  it('names a member of the team who never joined the topic', async () => {
    const RELAY = 'e'.repeat(64)
    const PRIVATE = '6f0b2c4d-8e1a-4b3c-9d5e-7f6a8b9c0d1e'
    const FRONT = '7a1c3e5f-9b2d-4c4e-8f6a-1b3d5f7a9c2e'
    const d = '2c4e6a8b-0d1f-4a3c-9e5b-7d9f1b3c5e7a'
    const ask = `30840:${MIKY}:${d}`
    const at = 1_700_000_100
    relay.held.push(
      profile(ANA),
      sign({ kind: 39000, pubkey: RELAY, created_at: at, content: '', tags: [['d', PRIVATE], ['name', 'Leadership'], ['private'], ['front', FRONT]] }),
      sign({ kind: 39000, pubkey: RELAY, created_at: at, content: '', tags: [['d', FRONT], ['name', 'Leadership'], ['front-of', PRIVATE], ['closed']] }),
      sign({ kind: 30890, pubkey: RELAY, created_at: at, content: '', tags: [['d', PRIVATE]] }),
      sign({ kind: 30890, pubkey: RELAY, created_at: at, content: '', tags: [['d', FRONT], ['a', ask, '', 'space']] }),
      sign({ kind: 39002, pubkey: RELAY, created_at: at, content: '', tags: [['d', PRIVATE], ['p', MIKY], ['p', ANA]] }),
      sign({ kind: 9021, pubkey: ANA, created_at: at, content: '', tags: [['h', PRIVATE]] }),
      sign({ kind: 30840, pubkey: MIKY, created_at: at, content: '', tags: [['d', d], ['h', FRONT]] }),
    )
    const { listed } = await readTopicPlace({ address: ask, folder: FRONT })
    expect(listed.map((one) => one.pubkey)).toContain(ANA)
  })
})
