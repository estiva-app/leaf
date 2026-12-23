/**
 * Everything Leaf keeps in this browser goes: what its signed-out page does at a sign-out anywhere (LEAFO-12).
 *
 * The tab only passes through that page, so this loads the shared copy's code and nothing of Leaf's own. It names what
 * stays, never what goes: a thing Leaf starts to keep later is cleared without anybody remembering to add it here.
 * The sign-out's mark goes first and then the sign-in, so an open tab ends as signed out and holds nothing of what was
 * being typed.
 *
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/signing-out-clears-what-every-app-keeps-on-that-computer-what-you-read-and-what-you-typed.md
 */
import { createCaughtUpAt, createDeviceCopy, indexedDbSnapshotStorage, memorySnapshotStorage, type IdbFactoryLike } from '@estiva-app/platform'

/** Settings of this device: they say nothing of who was here. */
const KEPT = ['leaf.readstate.slot', 'leaf.sidebarFolded']

const copy = createDeviceCopy({
  storage: () =>
    typeof indexedDB === 'undefined' ? memorySnapshotStorage() : indexedDbSnapshotStorage(indexedDB as unknown as IdbFactoryLike, 'leaf-device-copy'),
  ownerStorage: () => localStorage,
  ownerKey: 'leaf-device-copy-owner',
  version: 1,
  caughtUpAt: createCaughtUpAt({ storageKey: 'leaf.caughtUpAt', storage: () => localStorage }),
})

/** Never throws. What does not finish while the page holds the tab is finished when Leaf is next opened. */
export async function forgetOnDevice(): Promise<void> {
  try {
    localStorage.setItem('leaf.estiva-id.signed-out', String(Date.now()))
    localStorage.removeItem('leaf.estiva-id.token')
    const stay = [...KEPT, 'leaf.estiva-id.signed-out']
    for (const key of Object.keys(localStorage)) if (!stay.includes(key)) localStorage.removeItem(key)
  } catch {
    // Blocked storage keeps nothing.
  }
  await copy.clear().catch(() => undefined)
}
