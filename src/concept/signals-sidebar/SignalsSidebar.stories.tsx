import type { Meta, StoryObj } from '@storybook/react-vite'
import { mocked } from 'storybook/test'
import { BODY_SLOT, type ForeignObject } from '@estiva-app/interop'
import { descriptionTextToBlockDocument, serializeBlockDocument } from '@estiva-app/protocol'
import { ToastProvider } from '@estiva-app/ui'
import { useThreads } from '../../comments/useThreads'
import { query, viewerPubkey } from '../../relay/bridge'
import { FilePage } from '../../pages/FilePage'
import { answer, factsOf } from '../../pages/fixtures/relay'
import { MIKY, PROFILES, threadsOn } from '../../pages/fixtures/shipFiles'

/*
  Concept (Miky, 15 Dec): today's Leaf page, FilePage itself, with the Signals sidebar in the comments' place. The same
  part Ship's documents open. Only the relay's reads are handed in, as in the File page stories.
*/

const FOLDER = '05ed05b2-0687-4be9-a096-7ab21d79fad4'

/** The brainstorm page the Shaping in Ship project lists. */
function brainstorm(): ForeignObject {
  return {
    kind: 30842,
    ref: `30842:${MIKY}:where-shaping-happens`,
    address: `30842:${MIKY}:where-shaping-happens`,
    folder: FOLDER,
    naddr: 'naddr1whereshapinghappens',
    eventId: 'e'.repeat(64),
    meta: [],
    actions: [],
    slots: {
      title: { value: 'Brainstorm: where shaping happens' },
      subtitle: { value: 'For Shaping in Ship. Drag signals in from the right and write around them.' },
      [BODY_SLOT]: {
        value: serializeBlockDocument(
          descriptionTextToBlockDocument(
            'Three prototypes sorted signals that were already made. None of them felt like the place to think. What does?\n\nWriting comes first. The signals are the material, beside the page, not the page itself.',
          ),
        ),
        format: 'blocks',
      },
    },
  } as unknown as ForeignObject
}

const meta = {
  title: 'Concept/Signals sidebar',
  component: FilePage,
  parameters: { layout: 'fullscreen' },
  args: { file: brainstorm(), loading: false, signals: 'open' },
  beforeEach: ({ args }) => {
    const file = args.file
    if (file) mocked(useThreads).mockReturnValue(threadsOn(file))
    mocked(viewerPubkey).mockReturnValue(MIKY)
    mocked(query).mockImplementation(async (filters) =>
      filters.some((f) => Array.isArray(f.kinds) && f.kinds.includes(0)) ? PROFILES : file ? answer(factsOf(file), filters) : [],
    )
  },
  decorators: [
    (Story) => (
      <ToastProvider>
        <div className="flex h-screen flex-col">
          <Story />
        </div>
      </ToastProvider>
    ),
  ],
} satisfies Meta<typeof FilePage>

export default meta
type Story = StoryObj<typeof meta>

/**
 * A Leaf page with its Signals sidebar open: the signals of the project that lists the page. Drag one onto the page, or
 * press it to put it at the end; search finds signals anywhere, and Add puts one on the place shown.
 */
export const LeafPageWithSignals: Story = { name: '1 · A Leaf page, signals beside it' }

/** The same page as today, with the bulb in its bar to open the signals. */
export const SignalsClosed: Story = { name: '2 · Closed: the bulb opens them', args: { signals: 'offered' } }
