import { renderHook } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'

const live = vi.hoisted(() => ({ state: 'live', heard: new Set<() => void>(), asked: [] as unknown[] }))
vi.mock('./client', () => ({
  relayClient: () => ({ state: () => live.state, onState: (hear: () => void) => (live.heard.add(hear), () => live.heard.delete(hear)) }),
}))
vi.mock('./bridge', () => ({
  viewerPubkey: () => 'a'.repeat(64),
  query: async (filters: unknown) => {
    live.asked.push(filters)
    throw new Error('query failed: relay_membership_required')
  },
}))

const { act } = await import('@testing-library/react')
const { useAskWhenRefused } = await import('./useAskWhenRefused')
const becomes = (state: string) =>
  act(() => {
    live.state = state
    for (const hear of live.heard) hear()
  })

beforeEach(() => {
  live.state = 'live'
  live.asked.length = 0
})

it('a tab nobody touches asks the relay once when its live connection gives up, so it hears of a removal (LFB-39)', () => {
  renderHook(() => useAskWhenRefused(true))
  becomes('reconnecting')
  expect(live.asked).toHaveLength(0)
  becomes('failed')
  expect(live.asked).toHaveLength(1)
})

it('signed out, it asks nothing', () => {
  renderHook(() => useAskWhenRefused(false))
  becomes('failed')
  expect(live.asked).toHaveLength(0)
})
