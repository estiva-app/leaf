import { IconFileSpark } from '@tabler/icons-react'

/**
 * Concept (CLAUD-1, Miky 16 Dec): the icon before an Artifact's name, in a list, a chip and a card, so Claude's page
 * is told from a document at a glance. Drawn as the kit's KindIcon draws its icons (16px, stroke 1.5, secondary);
 * built, it is a new kind in KindIcon, `artifact`.
 */
export function ArtifactIcon({ size = 16 }: { size?: number }) {
  return <IconFileSpark size={size} stroke={1.5} className="shrink-0 text-text-secondary" aria-hidden />
}
