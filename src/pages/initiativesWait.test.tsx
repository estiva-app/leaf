import { ToastProvider, TooltipProvider } from '@estiva-app/ui'
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { waiting } from '../relay/readsWaiting'
import { ExploreTopicsView } from './ExploreTopicsPage'
import { TopicPageView } from './TopicPage'

/* The initiative pages opened while the signer on the device is asked again (PEEKS-26): loading shapes, with a word that they wait. */

const none = () => {}
const explore = (lists: 'loading' | 'failed') => <ExploreTopicsView lists={lists} tab="yours" onTab={none} onRetry={none} onJoin={none} />
const topic = (state: 'loading' | 'failed') => <TopicPageView state={state} directory={{}} comments={{ open: false, onOpenChange: none }} onRetry={none} />
const shown = (page: React.ReactNode) =>
  render(
    <TooltipProvider>
      <ToastProvider>{page}</ToastProvider>
    </TooltipProvider>,
  )
const line = () => screen.queryByText('Wait a moment…')

let held = 0
const wait = (by: 1 | -1) =>
  act(() => {
    held += by
    waiting(by)
  })
afterEach(() => {
  if (held) wait(-1)
  cleanup()
})

describe.each([
  ['Explore initiatives', explore],
  ['an initiative', topic],
])('%s while a read waits', (_, page) => {
  it('says to wait while it still loads, and stops when the wait ends', () => {
    shown(page('loading'))
    expect(line()).toBeNull()
    wait(1)
    expect(line()).toBeTruthy()
    wait(-1)
    expect(line()).toBeNull()
  })

  it('does not say to wait over a page that already says it did not load', () => {
    shown(page('failed'))
    wait(1)
    expect(line()).toBeNull()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy()
  })
})
