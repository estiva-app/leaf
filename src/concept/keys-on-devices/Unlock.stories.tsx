import type { Decorator, Meta, StoryObj } from '@storybook/react-vite'
import { EntryShell } from '@estiva-app/ui'
import { CONTINUE_LABEL, SHELL_COPY } from '@estiva-app/identity'
import { AuthShell } from '../../auth/AuthShell'
import { APP_TITLE } from '../../config'

/**
 * Prototype (PEEKS-2): Leaf when it holds no copy of the person's key.
 *
 * On iPhone and Mac, Safari keeps Leaf's copy apart from Estiva ID's, so the
 * first open asks for one passkey tap, before anything else (Miky, 11 Dec). It
 * is today's sign-in screen, word for word: only what the button does changes.
 * The same screen covers cleared storage and a sign-out in another tab.
 *
 * Read me: Estiva ID's Storybook, "Prototype/Keys on devices/Read me".
 */
/** An iPhone-sized window; the transform keeps the full-window screen inside it. */
const phone: Decorator = (Story) => (
  <div className="mx-auto my-6 h-[760px] w-[390px] overflow-hidden rounded-lg border border-border-default [transform:translateZ(0)]">
    <Story />
  </div>
)

const meta = {
  title: 'Prototype/Keys on devices/Leaf',
  component: AuthShell,
  parameters: { layout: 'fullscreen' },
  decorators: [phone],
  args: { onContinue: () => {} },
} satisfies Meta<typeof AuthShell>

export default meta
type Story = StoryObj<typeof meta>

/** iPhone, Leaf's first open after the change: one tap, then Home. */
export const FirstOpenOnSafari: Story = {
  name: 'iPhone: first open',
  args: { state: { phase: 'authenticating', reason: 'no_session' } },
}

/** Face ID is up; the button is held until it answers. */
export const Waiting: Story = {
  name: 'iPhone: waiting for Face ID',
  args: { state: { phase: 'authenticating', reason: 'no_session' } },
  render: () => (
    <EntryShell
      logo={<h1 className="text-h3 text-text-primary">{APP_TITLE}</h1>}
      className="fixed inset-0 z-50"
      message={SHELL_COPY.no_session}
      action={{ label: CONTINUE_LABEL, onClick: () => {}, disabled: true }}
    />
  ),
}

/** The passkey answered but Leaf's copy did not open. */
export const Failed: Story = {
  name: 'iPhone: did not open',
  args: { state: { phase: 'failed', reason: 'exchange_failed' } },
}
