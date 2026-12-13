import { ANSWERED_BY_ASK_SPARK, type Approval } from '@spark-outpost/contracts';
import { useAssistantSpeaker } from '../../api/assistant-identity.ts';
import { hourCycle } from '../../desktop/hour-cycle.ts';
import { commandAnswers, type CommandAnswers } from './command-answers.ts';

export function useCommandAnswers(approvals: readonly Approval[]): CommandAnswers {
  const byAssistant = approvals.some((approval) => approval.note === ANSWERED_BY_ASK_SPARK);
  return commandAnswers(approvals, hourCycle(), useAssistantSpeaker(byAssistant));
}
