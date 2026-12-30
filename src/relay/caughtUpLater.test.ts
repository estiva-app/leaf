import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { caughtUpLater, subscribeCaughtUpLater } from './caughtUpLater'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

it('changes found together make the screens read again once, and one found later makes them read again too', () => {
  const readAgain = vi.fn()
  const stop = subscribeCaughtUpLater(readAgain)
  caughtUpLater()
  vi.advanceTimersByTime(1_500)
  caughtUpLater()
  vi.advanceTimersByTime(5_000)
  expect(readAgain).toHaveBeenCalledTimes(1)
  // A slower comparison finds another deleted page.
  caughtUpLater()
  vi.advanceTimersByTime(5_000)
  expect(readAgain).toHaveBeenCalledTimes(2)
  stop()
})
