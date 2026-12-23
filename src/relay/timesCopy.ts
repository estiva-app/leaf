import { createTimesCopy } from '@estiva-app/platform'

/**
 * When each file last changed (SPEC §6.13's times read), kept on this device beside the copy, as Peek keeps it: Home and
 * the initiatives are ordered by it, so a reopen draws them in order before the relay answers (LEAFO-5), and asks only
 * what is new. It names the files and teams this person reads, so it goes whenever the copy goes (`deviceCopy.ts`).
 *
 * why: https://github.com/estiva-app/estiva-docs/blob/main/decisions/a-times-answer-only-grows-so-a-copy-asks-only-what-is-new.md
 */
export const timesCopy = createTimesCopy({
  storageKey: 'leaf.timesCopy',
  storage: () => (typeof localStorage === 'undefined' ? null : localStorage),
})
