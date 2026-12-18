import type { Meta, StoryObj } from '@storybook/react-vite'
import { useEffect } from 'react'
import { waiting } from '../relay/readsWaiting'
import { WaitingLine } from './WaitingLine'

const meta = {
  title: 'Pages/WaitingLine',
  component: WaitingLine,
  decorators: [
    (Story) => {
      // One read of the tab waits for as long as the story is open.
      useEffect(() => {
        waiting(1)
        return () => waiting(-1)
      }, [])
      return <Story />
    },
  ],
} satisfies Meta<typeof WaitingLine>

export default meta
type Story = StoryObj<typeof meta>

/** A page still loading while a read waits for the relay. */
export const Waiting: Story = { args: { loading: true } }
