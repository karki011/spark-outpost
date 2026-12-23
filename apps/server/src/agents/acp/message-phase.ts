import type { MessagePhase, ProviderOutput } from '../../providers/provider.ts';
import { objectFields } from './object-fields.ts';

const CODEX_PHASES: Record<string, MessagePhase> = {
  commentary: 'commentary',
  final_answer: 'final',
};

export function messagePhase(meta: unknown): { phase?: MessagePhase } {
  const reported = objectFields(objectFields(meta).codex).phase;
  if (typeof reported !== 'string' || !Object.hasOwn(CODEX_PHASES, reported)) return {};
  return { phase: CODEX_PHASES[reported]! };
}

export function messageEnd(meta: unknown): ProviderOutput[] {
  const { codex, spark } = objectFields(meta);
  const ended = [codex, spark].some((from) => objectFields(from).messageEnded === true);
  return ended ? [{ kind: 'message_ended' }] : [];
}
