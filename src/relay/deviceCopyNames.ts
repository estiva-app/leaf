import type { CopyInPage } from '@estiva-app/platform/copy-in-page'

/**
 * What the copy on the device goes by, for the app (`deviceCopy.ts`) and for the page's own script, which `vite.config.ts`
 * writes: the build imports this too, so nothing of the app is imported here.
 */
export const COPY_IN_PAGE: CopyInPage = {
  /** Leaf's own database, apart from Peek's and Ship's on their own addresses and from the shared copy to come. */
  database: 'leaf-device-copy',
  /** Whose copy this device last held: somebody else signing in wipes it first. */
  ownerKey: 'leaf-device-copy-owner',
  /** Where the read the page started waits for the app, on `window`. */
  name: '__leafCopyEarly',
}
