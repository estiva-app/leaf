/*
  Concept (Private, Shared, Secret): a private note's colour, the theme's accent wash, so it never reads as a comment,
  whose colour stays the warning wash (Miky, 2 December). The card and the words it is about share it. Plain strings
  here, so Tailwind finds the classes and the Storybook transform can put them in the kit's highlight.
*/

/** A private note's card: its background and edge. */
export const NOTE_SURFACE = 'rounded-lg border border-accent-outline bg-accent-muted'

/** The words a private note is about, at rest and while its note is open, as the kit's comment highlight in the note's colour. */
export const NOTE_HIGHLIGHT = {
  rest: 'cursor-pointer rounded-sm bg-accent-muted',
  active: 'cursor-pointer rounded-sm bg-accent-muted underline decoration-accent-primary decoration-2 underline-offset-4',
}
