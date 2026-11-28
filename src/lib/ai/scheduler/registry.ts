/**
 * BEMMS AI — Background Agent Registry
 *
 * Central registry for scheduled/background monitoring agents.
 */

import type { BackgroundAgentDefinition, BackgroundAgentType } from './types';
import { getLogger } from '@/lib/logger';

const log = getLogger('ai:scheduler:registry');

const registry = new Map<BackgroundAgentType, BackgroundAgentDefinition>();

export function registerBackgroundAgent(agent: BackgroundAgentDefinition): void {
  if (registry.has(agent.type)) {
    log.warn(`Background agent "${agent.type}" is already registered — overwriting`);
  }
  registry.set(agent.type, agent);
  log.debug(`Background agent registered: ${agent.type}`, {
    name: agent.name,
    defaultCron: agent.defaultCron,
  });
}

export function getBackgroundAgent(type: BackgroundAgentType): BackgroundAgentDefinition | undefined {
  return registry.get(type);
}

export function getAllBackgroundAgents(): BackgroundAgentDefinition[] {
  return Array.from(registry.values());
}
