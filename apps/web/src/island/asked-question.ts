import {
  CHECKPOINT_OPTION,
  clarifyOptionId,
  type Approval,
  type ApprovalOption,
  type QuestionAnswerInput,
} from '@spark-outpost/contracts';
import { clarifyAnswer, plainPick } from '../chat/checkpoints/checkpoint-model.ts';

export interface QuestionPick {
  label: string;
  recommended?: boolean;
  optionId: string;
  note?: string;
  answers?: QuestionAnswerInput[];
}

export function askedChoices(approval: Approval | null): string[] | null {
  const checkpoint = approval?.payload.checkpoint;
  if (checkpoint?.kind !== 'clarify' || checkpoint.questions.length !== 1) return null;
  const question = checkpoint.questions[0]!;
  if (question.pick === 'many' || question.options.length === 0) return null;
  return [...question.options];
}

export function askedPrompt(approval: Approval): string | null {
  const checkpoint = approval.payload.checkpoint;
  if (!checkpoint) return null;
  const asked = checkpoint.questions.length === 1 ? checkpoint.questions[0]!.question : '';
  return asked || checkpoint.question || null;
}

function askedPick(approval: Approval, choice: string): QuestionPick {
  const questions = approval.payload.checkpoint?.questions ?? [];
  const given = [{ picks: [choice], text: '' }];
  const note = clarifyAnswer(questions, given, '');
  const label = plainPick(choice);
  const recommended = label !== choice;
  const pick = { label, recommended, optionId: CHECKPOINT_OPTION.answer, note };
  return approval.payload.form === undefined ? pick : { ...pick, answers: given };
}

export function questionPicks(approval: Approval): QuestionPick[] {
  const choices = approval.payload.checkpoint?.choices ?? [];
  if (choices.length > 0) {
    return choices.map((label, index) => ({ label, optionId: clarifyOptionId(index) }));
  }
  return (askedChoices(approval) ?? []).map((label) => askedPick(approval, label));
}

export function pickDecision(pick: QuestionPick, who: string) {
  const option: ApprovalOption = { optionId: pick.optionId, name: pick.label, kind: 'allow_once' };
  return {
    option,
    scope: 'once' as const,
    said: { title: `Got it, using ${pick.label}`, sub: `${who} carries on.` },
    ...(pick.note === undefined ? {} : { note: pick.note }),
    ...(pick.answers === undefined ? {} : { answers: pick.answers }),
  };
}
