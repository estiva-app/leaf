import type { AgentOf } from '@estiva-app/ui'

/**
 * Concept (agent-as-its-person, 7d1eccd7): which agent keys are drawn as their person. The build finds the person from
 * the agent's signed profile (`ownerOf`); this prototype is handed it by the story, so nothing here reads the relay.
 */
export const CONCEPT_TWINS: Record<string, { name: string; picture?: string; agent: AgentOf }> = {}

/** The person an agent's key is drawn as, with the agent, or undefined for anyone else. */
export const twinOf = (pubkey: string | undefined) => (pubkey ? CONCEPT_TWINS[pubkey] : undefined)
