import type { Meta, StoryObj } from '@storybook/react-vite'
import { Button, Menu } from '@estiva-app/ui'
import { MarkWordRows } from './MarkAs'

const meta = {
  title: 'Document/MarkWordRows',
  component: MarkWordRows,
  args: { onPick: () => {} },
  render: (args) => (
    <Menu trigger={<Button variant="outlined" size="small">{args.sorting ? 'Sort as…' : 'Mark as…'}</Button>}>
      <MarkWordRows {...args} />
    </Menu>
  ),
} satisfies Meta<typeof MarkWordRows>

export default meta
type Story = StoryObj<typeof meta>

/** Mark as…: Highlight, a mark not sorted yet, then the seven words. */
export const MarkAs: Story = {}

/** Sort as… on a Highlight not sorted yet: the seven words only. */
export const SortAs: Story = { args: { sorting: true } }
