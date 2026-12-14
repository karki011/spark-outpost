import type { AskSparkAction } from '@spark-outpost/contracts';

export interface MentionSpark {
  id: string;
  name: string;
}

export type BoxIntent<T extends MentionSpark> =
  | { kind: 'ask'; question: string }
  | { kind: 'handoff'; spark: T; request: string }
  | { kind: 'no-request'; spark: T }
  | { kind: 'unknown'; name: string };

const AFTER_NAME = /^[\s,:.!?]|^$/;

function named<T extends MentionSpark>(rest: string, sparks: readonly T[]): T | null {
  const lower = rest.toLowerCase();
  const longestFirst = [...sparks].sort((a, b) => b.name.length - a.name.length);
  return (
    longestFirst.find((spark) => {
      const name = spark.name.toLowerCase();
      return lower.startsWith(name) && AFTER_NAME.test(lower.slice(name.length));
    }) ?? null
  );
}

export function boxIntent<T extends MentionSpark>(
  text: string,
  sparks: readonly T[],
): BoxIntent<T> {
  const question = text.trim();
  if (!question.startsWith('@')) return { kind: 'ask', question };
  const rest = question.slice(1);
  const spark = named(rest, sparks);
  if (!spark) return { kind: 'unknown', name: rest.split(/\s/, 1)[0] ?? '' };
  const request = rest
    .slice(spark.name.length)
    .replace(/^[\s,:]+/, '')
    .trim();
  return request ? { kind: 'handoff', spark, request } : { kind: 'no-request', spark };
}

export function unknownSparkLine(name: string, sparks: readonly MentionSpark[]): string {
  const known = sparks.map((spark) => spark.name).join(', ') || 'none yet';
  return `No Spark called ${name || '@'}. Sparks: ${known}.`;
}

export interface HandoffDraft {
  spark: MentionSpark;
  request: string;
  text: string;
  spoken: boolean;
  messageId: string;
}

export interface HandoffCamp {
  id: string;
  name: string;
}

export function handoffAction(draft: HandoffDraft, camp: HandoffCamp | null): AskSparkAction {
  return {
    action: 'ask_spark',
    op: 'hand_to_spark',
    summary: `Hand a job to ${draft.spark.name}`,
    conversationId: null,
    projectId: camp?.id ?? null,
    approvalId: null,
    answer: null,
    ticket: null,
    text: draft.request,
    meeting: null,
    handoff: {
      sparkId: draft.spark.id,
      sparkName: draft.spark.name,
      messageId: draft.messageId,
      place: { kind: 'camp', name: camp?.name ?? '' },
    },
  };
}
