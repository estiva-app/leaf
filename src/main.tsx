import './auth/forgetFirst'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { AuthShell } from './auth/AuthShell'
import { bootAuth, enterFromShell } from './auth/boot'
import { comeBack, followOtherTabs, keepOwnDrafts } from './auth/estivaId'
import { SessionGate } from './auth/SessionGate'
import { checkKeyWhileSignedOut } from './auth/deviceKeys'
import { startKeptPage } from '@estiva-app/platform/kept-page'
import { ErrorBoundary } from '@estiva-app/ui'
import { startErrorReports } from './lib/errorReports'
import { startPageTimings } from './lib/pageTimings'
import { savedScreen } from './lib/savedScreen'
import { readDeviceCopyEarly } from './relay/deviceCopy'

// The screen as it was last seen, if the page showed it, gives way to the live one once that has drawn (LEAFO-5).
savedScreen.watch()

// What this device keeps is read while the app's own code loads, not after it: a page opened before draws from it (LEAFO-6).
readDeviceCopyEarly()

// A crash anywhere in Leaf is reported to Estiva ID, built from a fixed list (PROD-4).
startErrorReports()
// How long each page took to open, from the tab's start: before sign-in, which may leave for Estiva ID and come back.
startPageTimings()
// Leaf's own page is kept on the device, so a new tab does not wait for the server. Only a build has the worker for it.
if (import.meta.env.PROD) startKeptPage()

// Settle who this load belongs to first, then render: the app itself is imported
// only once sign-in is settled, so nothing in it evaluates as the wrong person.
void (async () => {
  const root = createRoot(document.getElementById('root')!)
  const boot = await bootAuth()
  if (boot.kind === 'leaving') return
  if (boot.kind === 'shell') {
    // Back by itself once its person signs in again in any app (PEEKS-32); on Safari, a sign-out wipes the key in Leaf's
    // frame too (PEEKS-7).
    checkKeyWhileSignedOut('reason' in boot.state ? comeBack(boot.state.reason) : undefined)
    root.render(
      <StrictMode>
        <ErrorBoundary label="app" fallbackClassName="h-screen flex flex-col">
          <AuthShell state={boot.state} onContinue={() => void enterFromShell()} />
        </ErrorBoundary>
      </StrictMode>,
    )
    return
  }
  keepOwnDrafts()
  const { App } = await import('./App')
  followOtherTabs()
  // Each screen is kept as it is seen, for the next tab, for the person this page entered the app as.
  savedScreen.keep()
  // Before a page opens on words a tab closed on (LFB-31).
  await (await import('./document/keptText')).noteOpenTabs()
  // A topic read just before the tab goes away still reaches the relay.
  ;(await import('./relay/readState')).installReadStateFlush()
  // A sign-in that ends from here on draws the passkey screen in the page's place (AUT-5).
  root.render(
    <StrictMode>
      {/* The last line of defence: a crash outside the page (the frame, the
          sidebar, the session gate) shows the message full-screen instead of
          a blank page. The page itself has its own, inside the frame (App). */}
      <ErrorBoundary label="app" fallbackClassName="h-screen flex flex-col">
        <SessionGate>
          <App />
        </SessionGate>
      </ErrorBoundary>
    </StrictMode>,
  )
})()
