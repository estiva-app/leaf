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

export const savedScreen = createSavedScreen({ app: 'leaf', isScreen: () => KEPT.test(location.pathname) && loaded() && !signInShown() })
