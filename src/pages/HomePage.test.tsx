import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { waiting } from '../relay/readsWaiting'
import { HomePage } from './HomePage'

afterEach(cleanup)

/* Home opened while the signer on the device is asked again (PEEKS-26): loading shapes, with a word that it waits. */
describe('Home while a read waits', () => {
  const home = (recent: null | []) => <HomePage relay="wss://relay.example" state="live" name="Ana" recent={recent} />

  it('says to wait while its list still loads, and stops when the wait ends', () => {
    render(home(null))
    expect(screen.queryByText('Wait a moment…')).toBeNull()
    act(() => waiting(1))
    expect(screen.getByText('Wait a moment…')).toBeTruthy()
    act(() => waiting(-1))
    expect(screen.queryByText('Wait a moment…')).toBeNull()
  })

  it('says nothing of a wait once its list is drawn', () => {
    render(home([]))
    act(() => waiting(1))
    expect(screen.queryByText('Wait a moment…')).toBeNull()
    act(() => waiting(-1))
  })
})
