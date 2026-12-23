/**
 * Home and an initiative's page as they were last seen, on screen before Leaf's own code has loaded, and replaced by the
 * live page once it has drawn (LEAFO-5). The rules are the shared package's, the same as Ship's. `vite.config.ts` writes
 * the script that shows it into `index.html`; `relay/deviceCopy.ts` clears it with the copy.
 *
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/leaf-keeps-its-own-copy-as-ship-does-and-a-document-shown-from-it-can-be-typed-in-at-once.md
 */
import { createSavedScreen } from '@estiva-app/platform/saved-screen'

/** A document is not kept: it opens from the copy, ready to type in (LEAFO-6). */
const KEPT = /^\/(topic\/[^/]+)?$/

/** The page shows the sign-in screen, or the Continue screen over the page while the key is locked. */
const signInShown = () => document.querySelector('[data-sign-in]') !== null

/** Home or an initiative's page says it is read and drawn (`data-loaded`): one that didn't load never takes a good one's place. */
const loaded = () => document.querySelector('[data-loaded]') !== null

/** The teams the relay last listed in this browser: what a saved screen may show in its sidebar. */
const LISTED = 'leaf.listedTeams'
/** The teams the relay last listed to this tab. */
let listedHere: readonly string[] = []
/** Another tab was listed the teams since, without one this tab still shows: nothing this tab shows is saved again. */
let behind = false

export const savedScreen = createSavedScreen({ app: 'leaf', isScreen: () => !behind && KEPT.test(location.pathname) && loaded() && !signInShown() })

function listedBefore(): string[] {
  try {
    return JSON.parse(localStorage.getItem(LISTED) ?? '[]') as string[]
  } catch {
    return []
  }
}

/**
 * The relay has listed the teams this person reads. One that any tab was listed before and is not among them is lost,
 * and every saved screen may show it.
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/someone-you-remove-loses-access-at-once.md
 */
export function noteListedTeams(ids: readonly string[]): void {
  // An old list drawn again is not a new answer.
  if (behind || (ids.length === listedHere.length && ids.every((id) => listedHere.includes(id)))) return
  if ([...listedBefore(), ...listedHere].some((id) => !ids.includes(id))) savedScreen.clear()
  listedHere = ids
  try {
    localStorage.setItem(LISTED, JSON.stringify(ids))
  } catch {
    // Without the list, nothing would say later that one of these was lost.
    savedScreen.clear()
  }
}

/** The copy goes, and the list with it. */
export function forgetSavedScreens(): void {
  savedScreen.clear()
  try {
    localStorage.removeItem(LISTED)
  } catch {
    // No storage, so no list.
  }
}

if (typeof window !== 'undefined')
  window.addEventListener('storage', ({ key, newValue }) => {
    if (key === LISTED && newValue && listedHere.some((id) => !listedBefore().includes(id))) behind = true
  })
