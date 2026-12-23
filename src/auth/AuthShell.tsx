import { CONTINUE_LABEL, isRecoverable, RETRY_LABEL, SHELL_COPY, type ShellState } from '@estiva-app/identity'
import { EntryShell } from '@estiva-app/ui'
import { useEffect } from 'react'
import { APP_TITLE } from '../config'
import { savedScreen } from '../lib/savedScreen'

export interface AuthShellProps {
  state: ShellState
  onContinue: () => void
  /**
   * Safari keeps each app's frame apart, so the passkey tap has to run in the
   * frame Estiva ID's signer draws (PEEKS-7, as Peek): this address, shown where
   * the button would be. `onContinue` is then not used.
   */
  tapFrameSrc?: string
}

/**
 * What shows while nobody is signed in: the app's name, one line and at most one
 * button. The screen is the package's `EntryShell`, the one Peek and Ship draw,
 * and the words are `@estiva-app/identity`'s, so every app says the same. It
 * fills the window; mid-session `SessionGate` draws it in place of the page.
 */
export function AuthShell({ state, onContinue, tapFrameSrc }: AuthShellProps) {
  // Never under a page as it was last seen, and never kept as one (`savedScreen`).
  useEffect(() => savedScreen.reveal(), [])
  const logo = (
    <h1 data-sign-in="" className="text-h3 text-text-primary">
      {APP_TITLE}
    </h1>
  )
  if (tapFrameSrc) {
    return (
      <EntryShell
        logo={logo}
        className="fixed inset-0 z-50"
        message={
          <>
            {SHELL_COPY.no_session}
            {/* @estiva-escape(no-raw-element): the passkey tap must run inside Estiva ID's own page, which draws the button */}
            <iframe
              aria-label={CONTINUE_LABEL}
              src={tapFrameSrc}
              allow="publickey-credentials-get"
              className="mx-auto mt-4 block h-10 w-60 border-0"
            />
          </>
        }
      />
    )
  }
  if (state.phase === 'checking' || state.phase === 'entering' || state.phase === 'ready') {
    return <EntryShell logo={logo} busy className="fixed inset-0 z-50" />
  }
  const { reason } = state
  return (
    <EntryShell
      logo={logo}
      className="fixed inset-0 z-50"
      message={SHELL_COPY[reason]}
      // A reason a passkey cannot clear (an inactive account, a refused token) gets no button.
      action={isRecoverable(reason) ? { label: state.phase === 'authenticating' ? CONTINUE_LABEL : RETRY_LABEL, onClick: onContinue } : undefined}
    />
  )
}
