import type { BusyEnterAction } from '@spark-outpost/contracts';
import { MAC } from '../../ui/shortcuts.ts';
import type { AttachmentsState } from '../attachments/use-attachments.ts';
import { PLAN_REPLY_PLACEHOLDER } from '../plans/plan-reply.ts';
import { TURN_FACTS, busyHint, busyPlaceholder, type BusyFacts } from '../queue/busy-wording.ts';

export function composerHint(
  attachments: AttachmentsState,
  queueing: boolean,
  preferred: BusyEnterAction,
  facts: BusyFacts = TURN_FACTS,
  compact = false,
): string {
  if (attachments.uploading) return 'Uploading your files…';
  if (attachments.failed) return 'Remove or retry the files that failed';
  if (queueing && facts.wait.kind !== 'turn') return busyHint(preferred, MAC, facts, compact);
  return '';
}

interface PlaceholderFacts {
  welcome?: boolean;
  queueing: boolean;
  planWaiting?: boolean;
  preferred: BusyEnterAction;
  busy?: BusyFacts;
  hasRepos: boolean;
  hasSparks: boolean;
}

export function composerPlaceholder(facts: PlaceholderFacts): string {
  if (facts.queueing && facts.planWaiting) return PLAN_REPLY_PLACEHOLDER;
  if (facts.queueing) return busyPlaceholder(facts.preferred, facts.busy ?? TURN_FACTS);
  if (facts.welcome && !facts.hasSparks) return 'Ask Spark anything…';
  if (facts.hasRepos && facts.hasSparks)
    return 'Ask anything. @ for files or a Spark, / for commands';
  if (facts.hasRepos) return 'Ask anything. @ for files, / for commands';
  if (facts.hasSparks) return 'Ask anything. @ for a Spark, / for commands';
  return 'Ask anything. / for commands';
}

export function focusAtEnd(input: HTMLTextAreaElement): void {
  input.focus();
  input.setSelectionRange(input.value.length, input.value.length);
}

export function focusMovesToSlashMenu(next: EventTarget | null): boolean {
  return next instanceof Element && next.closest('.slashpop') !== null;
}
