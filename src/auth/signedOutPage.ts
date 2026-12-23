/** Leaf's signed-out page: Estiva ID sends the tab here at a sign-out, and it goes straight back (`forgetOnDevice.ts`). */
import { runSignedOutPage } from '@estiva-app/identity'
import { ID_CONFIG } from '../config'
import { forgetOnDevice } from './forgetOnDevice'

const base = ID_CONFIG?.base
if (base) void runSignedOutPage({ base, referrer: document.referrer, clear: forgetOnDevice, navigate: (url) => window.location.replace(url) })
