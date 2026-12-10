import type { ConversationDetail } from '@spark-outpost/contracts';
import { workingSparks } from '../../crew/conversation-crew.ts';

export function runSparks(detail: ConversationDetail, runId: string): string[] {
  return workingSparks(detail.orchestrations?.[runId]);
}

export function sparksText(names: readonly string[]): string {
  if (names.length === 1) return names[0]!;
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.length} Sparks`;
}

export function sparkReader(names: readonly string[]): string {
  return names.length === 1 ? names[0]! : 'a running Spark';
}

export function sentenceStart(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
