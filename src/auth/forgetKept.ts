/**
 * What Leaf keeps in this browser's `localStorage` goes, at Leaf's own Sign out and at a sign-out anywhere (LEAFO-12). It
 * names what stays, never what goes: a thing Leaf starts to keep later is cleared without anybody remembering to add it.
 *
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/signing-out-clears-what-every-app-keeps-on-that-computer-what-you-read-and-what-you-typed.md
 */

/** Settings of this device: they say nothing of who was here. */
const SETTINGS = ['leaf.readstate.slot', 'leaf.sidebarFolded']

/** Never throws. */
export function forgetKept(): void {
  try {
    // The mark first and then the sign-in, so an open tab ends as signed out and holds nothing of what was being typed.
    localStorage.setItem('leaf.estiva-id.signed-out', String(Date.now()))
    localStorage.removeItem('leaf.estiva-id.token')
    // The copy's owner mark stays: it is what makes the next open finish a clear that did not.
    const stay = [...SETTINGS, 'leaf.estiva-id.signed-out', 'leaf-device-copy-owner']
    for (const key of Object.keys(localStorage)) if (!stay.includes(key)) localStorage.removeItem(key)
    // A draft an open tab still writes after this belongs to nobody (`draftsBelongTo`), and goes when somebody signs in.
    localStorage.setItem('estiva.draft-person.v1', 'signed-out')
  } catch {
    // Blocked storage keeps nothing.
  }
}
