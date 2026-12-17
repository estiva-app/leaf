import type { Meta, StoryObj } from '@storybook/react-vite'
import type { PageHighlight } from './pageHighlights'
import { MarginMarks } from './PageHighlights'

/** A highlight as a page reads it, for the margin. */
const mark = (address: string, title: string, word: PageHighlight['word']): PageHighlight => ({
  address,
  title,
  word,
  passages: [{ blocks: ['a00000000001'], pin: 'e'.repeat(64) }],
  author: 'f'.repeat(64),
  createdAt: 1_765_000_000,
  prevs: { title: address, word: address, deleted: address },
})

const decision = mark('30852:story:decision', 'Share from the bar.', 'decision')
const concern = mark('30852:story:concern', 'People give up on the second step', 'concern')

const meta = {
  title: 'Document/MarginMarks',
  component: MarginMarks,
  args: { here: [decision], unopened: new Set<string>(), onOpen: () => {} },
} satisfies Meta<typeof MarginMarks>

export default meta
type Story = StoryObj<typeof meta>

/** One mark starting on the line, opened before: its word's icon in its colour. */
export const One: Story = {}

/** One mark an agent made that this reader has not opened: the same button at half strength. */
export const Unopened: Story = { args: { unopened: new Set([decision.address]) } }

/** Several marks starting on one line: the highlight icon and how many; its menu names each. */
export const Several: Story = { args: { here: [decision, concern] } }
