/**
 * A private team's Members, for someone outside it: people only, as Peek's team Members lists them (NOA-7). A row the
 * relay still holds for a person's agent, or for a bot that is nobody's, is neither drawn nor counted. The relay is
 * stubbed at Leaf's one read of the roster and every profile; the owner tag is signed as Estiva ID signs it.
 */
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SignedEvent } from '@estiva-app/protocol'
import { schnorr } from '@noble/curves/secp256k1'
import { sha256 } from '@noble/hashes/sha256'
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils'

const MIKY_SECRET = hexToBytes('0f'.repeat(32))
const MIKY = bytesToHex(schnorr.getPublicKey(MIKY_SECRET))
const KATERINA = 'b'.repeat(64)
const CLAUDE = 'c'.repeat(64)
const SERVICE = 'e'.repeat(64)

const profile = (pubkey: string, content: object, tags: string[][] = []): SignedEvent => ({ id: pubkey, pubkey, kind: 0, created_at: 1_760_000_000, tags, content: JSON.stringify(content), sig: '' })
const EVENTS: SignedEvent[] = [
  { id: 'd'.repeat(64), pubkey: 'd'.repeat(64), kind: 13534, created_at: 1_760_000_000, tags: [MIKY, KATERINA, CLAUDE, SERVICE].map((key) => ['member', key]), content: '', sig: '' },
  profile(MIKY, { name: 'Miky' }),
  profile(KATERINA, { name: 'Katerina' }),
  // Miky's Claude: its profile names him by a NIP-OA tag he signed.
  profile(CLAUDE, { name: 'Claude', bot: true }, [['auth', MIKY, '', bytesToHex(schnorr.sign(sha256(utf8ToBytes(`nostr:agent-auth:${CLAUDE}:`)), MIKY_SECRET))]]),
  // A service's bot, which names nobody.
  profile(SERVICE, { name: 'Deploy bot', bot: true }),
]

vi.mock('../relay/bridge', () => ({
  viewerPubkey: () => 'a'.repeat(64),
  query: async (filters: { kinds?: number[] }[]) => {
    const kinds = filters.flatMap((f) => f.kinds ?? [])
    return EVENTS.filter((e) => kinds.includes(e.kind))
  },
}))

const { TeamMembers } = await import('./TeamMembers')

afterEach(cleanup)

describe('a private team’s Members in Leaf', () => {
  it('lists and counts its people only, when the relay’s list still names a person’s agent and a bot that is nobody’s (NOA-7)', async () => {
    const members = [MIKY, CLAUDE, KATERINA, SERVICE].map((pubkey) => ({ pubkey }) as never)
    render(<TeamMembers members={members} owners={[MIKY, CLAUDE]} onClose={() => {}} />)
    const dialog = await screen.findByRole('dialog', { name: /Members/ })
    await waitFor(() => expect(within(dialog).getByText('Miky')).toBeTruthy())
    expect(within(dialog).getByText('Katerina')).toBeTruthy()
    expect(dialog.textContent).not.toContain('Claude')
    expect(dialog.textContent).not.toContain('Deploy bot')
    expect(dialog.textContent).not.toContain('Someone')
    // The title's chip counts the two people, not the four keys the relay's list held.
    expect(dialog.textContent).toMatch(/Members\s*2(?!\d)/)
  })
})
