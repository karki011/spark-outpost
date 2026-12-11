import { needsGatedProvider } from '@spark-outpost/contracts';
import { gatedDefaultTarget } from '../api/run-target.ts';
import type { Handoff, SettingsPlace } from './spark-child.ts';

export const SPARKS_NEED_GATED = needsGatedProvider('Sparks');

export interface InheritedFrom {
  place: SettingsPlace | null;
  inChat: boolean;
}

async function gatedDefaults(h: Handoff): Promise<SettingsPlace | null> {
  const defaults = await gatedDefaultTarget(h.deps.db, h.input.workspaceId);
  if (!defaults || !h.deps.providers.has(defaults.provider)) return null;
  return {
    provider: defaults.provider,
    model: defaults.model ?? null,
    effort: defaults.effort ?? null,
    agentMode: defaults.agentMode ?? null,
  };
}

export function inheritedFrom(
  chatProvider: string,
  inChat: boolean,
  defaults: SettingsPlace | null,
): InheritedFrom | null {
  const customChat = chatProvider === 'acp';
  if (inChat && !customChat) return { place: null, inChat: true };
  if (defaults) return { place: defaults, inChat: false };
  return customChat ? null : { place: null, inChat };
}

export async function sparkInherits(h: Handoff, inChat: boolean): Promise<InheritedFrom | null> {
  const needsDefaults = !inChat || h.input.provider === 'acp';
  return inheritedFrom(h.input.provider, inChat, needsDefaults ? await gatedDefaults(h) : null);
}
