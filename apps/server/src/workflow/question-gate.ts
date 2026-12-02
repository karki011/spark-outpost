import {
  CHECKPOINT_OPTION,
  checkpointPayloadSchema,
  formQuestions,
  type ApprovalOption,
} from '@spark-outpost/contracts';
import type { NewApproval } from '../persistence/approvals.ts';
import type { RunCards } from '../run-store/run-store.ts';
import type {
  AgentQuestion,
  GateAnswer,
  QuestionGate,
  QuestionReply,
} from '../providers/provider.ts';
import type { RunObservations } from '../observations/run-observations.ts';
import { addressOpener } from './address-card.ts';
import { raiseWithdrawable } from './withdrawable-card.ts';
import type { ApprovalGate } from './approval-gate.ts';

export const QUESTION_OPTIONS: ApprovalOption[] = [
  { optionId: CHECKPOINT_OPTION.answer, name: 'Send', kind: 'allow_once' },
  { optionId: CHECKPOINT_OPTION.finish, name: 'Skip', kind: 'reject_once' },
];

const CANCEL: QuestionReply = { action: 'cancel' };

export function questionCard(runId: string, question: AgentQuestion): NewApproval {
  const { form } = question;
  const questions = formQuestions(form);
  return {
    runId,
    toolCallId: question.toolCallId,
    rpcId: question.rpcId,
    kind: 'clarify',
    title: questions.length === 1 ? questions[0]!.question : form.message || 'Questions',
    payload: {
      command: null,
      cwd: null,
      paths: [],
      diffs: [],
      truncated: false,
      checkpoint: checkpointPayloadSchema.parse({
        kind: 'clarify',
        question: form.message,
        reason: '',
        questions,
        agent: question.agent,
      }),
      form,
    },
    options: QUESTION_OPTIONS,
    reason: null,
  };
}

async function reply(cards: RunCards, answer: GateAnswer): Promise<QuestionReply> {
  if (answer.outcome !== 'selected' || !answer.approvalId) return CANCEL;
  const approval = await cards.getCard(answer.approvalId);
  if (approval?.status === 'denied') return { action: 'decline' };
  const answered =
    approval?.status === 'allowed' && approval.decisionOptionId === CHECKPOINT_OPTION.answer;
  if (!answered) return CANCEL;
  const content = await cards.cardAnswer(approval.id);
  return content ? { action: 'accept', content } : CANCEL;
}

export function createQuestionGate(
  cards: RunCards,
  runId: string,
  gate: ApprovalGate,
  observations?: RunObservations,
): QuestionGate {
  return {
    async ask(question, signal, agentCancel) {
      if (signal.aborted || agentCancel.aborted) return CANCEL;
      const card = questionCard(runId, question);
      return reply(cards, await raiseWithdrawable(cards, gate, card, signal, agentCancel));
    },
    open: addressOpener({ cards, runId, gate, observations }),
  };
}
