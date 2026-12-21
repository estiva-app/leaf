/**
 * Leaf's page-open timings: how long a person waited for a page to open goes
 * to Estiva ID, signed in, and on to Sentry, beside the crash reports. Built
 * from a fixed list by `@estiva-app/platform`'s timer: the kind of screen (the
 * same page names crash reports use), how it was opened, the wait. Never the
 * address, a title or which page it was. A new tab that passes through Estiva
 * ID to sign in is timed from its first page (Miky, 19 Nov).
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/page-open-timings-go-to-sentry-named-by-the-person-built-from-an-allowed-list.md
 */
import { browserPage, createPageTimer } from '@estiva-app/platform'
import { currentToken, onLeavingForSignIn } from '@/auth/estivaId'
import { ID_CONFIG } from '@/config'
import { onOpen } from '@/route'
import { SCREENS, screenOf } from './errorReports'

export const pageTimer = createPageTimer({
  endpoint: `${ID_CONFIG?.base ?? ''}/timing`,
  // The commit this bundle was built from (vite.config.ts), as crash reports say it.
  release: String(import.meta.env.VITE_LEAF_RELEASE ?? 'unknown'),
  // Signed out, or a build without sign-in: nothing is sent.
  token: () => (ID_CONFIG ? currentToken()?.accessToken : undefined),
  screen: () => screenOf(window.location.pathname),
  screens: SCREENS,
  page: browserPage(window),
  // Where the wait went: sign-in, code, Estiva ID and the relay with their counts, and Leaf's own work; and whether the
  // browser had anything kept. Leaf keeps no copy on the device yet ("Leaf opens instantly" gives it one), so every
  // page load says nothing was kept: Sentry then tells its first opens from its reopens once it keeps one.
  // why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-page-open-timing-also-carries-where-its-wait-went-and-a-move-inside-the-app-sends-it-too.md
  // why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/leaf-keeps-its-own-copy-as-ship-does-and-a-document-shown-from-it-can-be-typed-in-at-once.md
  tally: { kept: () => false },
})

/** Times this page load, then every page opened in place: a link, back or forward. Returns the way to stop. */
export function startPageTimings(): () => void {
  pageTimer.loaded()
  const offOpen = onOpen(() => pageTimer.opened())
  const offLeaving = onLeavingForSignIn(() => pageTimer.leaving())
  return () => {
    offOpen()
    offLeaving()
    pageTimer.stop()
  }
}
