/**
 * What `readMarkers` gives the page for judging what is new (HIGH-4): nothing when a slot would not decrypt, so a
 * mark already opened on another device is never drawn as new on a partial read; else every slot merged with this
 * tab's own marks, the later time kept.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const answer = vi.hoisted(() => ({ value: null as unknown }))
vi.mock('@estiva-app/conversation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@estiva-app/conversation')>()),
  fetchReadState: vi.fn(async () => answer.value),
}))
vi.mock('./bridge', () => ({
  query: vi.fn(async () => []),
  viewerPubkey: () => 'a'.repeat(64),
  changeWriter: { sign: vi.fn(), publish: vi.fn() },
}))
vi.mock('../auth/nip44', () => ({ nip44: {} }))
import { readMarkers } from './readState'

beforeEach(() => {
  answer.value = null
})

describe('readMarkers', () => {
  it('gives nothing when one of the person’s slots would not decrypt, so nothing is drawn as new on a partial read', async () => {
    answer.value = { reachable: true, complete: false, merged: { 'highlight:x': 1000 } }
    expect(await readMarkers()).toBeNull()
  })

  it('gives nothing when the relay does not answer', async () => {
    answer.value = { reachable: false, complete: true, merged: {} }
    expect(await readMarkers()).toBeNull()
  })

  it('gives every slot’s marks once all of them decrypt', async () => {
    answer.value = { reachable: true, complete: true, merged: { 'highlight:other': 1000 } }
    expect(await readMarkers()).toMatchObject({ 'highlight:other': 1000 })
  })
})
