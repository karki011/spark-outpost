import { CHECKPOINT_OPTION, clarifyOptionId } from '@spark-outpost/contracts';
import { NoteForm, type Decide } from './card-parts.tsx';
import { ClarifyFoot, holdOnField } from './clarify-parts.tsx';
import {
  answeredNote,
  offers,
  sentAnswers,
  shownAnswer,
  type CheckpointApproval,
} from './checkpoint-model.ts';
import { QuestionsBody } from './QuestionsBody.tsx';

interface BodyProps {
  approval: CheckpointApproval;
  decide: Decide;
}

function answerLines(approval: CheckpointApproval): (string | null)[] {
  const questions = approval.payload.checkpoint.questions;
  const note = answeredNote(approval);
  const sent = sentAnswers(questions, note);
  const answered = approval.decisionOptionId === CHECKPOINT_OPTION.answer;
  const guessed = approval.payload.form ? answered : !answered || note !== null;
  return questions.map((question, index) => {
    const answer = sent.answers[index];
    if (answer) return shownAnswer(question, answer);
    return guessed && question.default ? `Best guess: ${question.default}` : null;
  });
}

export function askedAnswer(approval: CheckpointApproval): string | null {
  return answerLines(approval)[0] ?? null;
}

export function AskedList({ approval }: { approval: CheckpointApproval }) {
  const questions = approval.payload.checkpoint.questions;
  const lines = answerLines(approval);
  return (
    <ol className="ck-asked">
      {questions.map((question, index) => (
        <li key={question.question}>
          <span className="ck-asked-q">{question.question}</span>{' '}
          {lines[index] && <b>→ {lines[index]}</b>}
        </li>
      ))}
    </ol>
  );
}

function ChoicesBody({ approval, decide }: BodyProps) {
  const choices = approval.payload.checkpoint.choices;
  return (
    <div className="ck-own" onFocus={holdOnField(decide.hold)}>
      {choices.length > 0 && (
        <div className="appr-acts ck-choices">
          {choices.map((choice, index) => (
            <button
              key={choice}
              type="button"
              className={index === 0 ? 'btn primary sm' : 'btn line sm'}
              disabled={decide.busy}
              onClick={() => decide(clarifyOptionId(index))}
            >
              {choice}
            </button>
          ))}
        </div>
      )}
      {offers(approval, CHECKPOINT_OPTION.answer) && (
        <NoteForm
          label={choices.length > 0 ? 'Something else…' : 'Type your answer'}
          initial=""
          submit="Send"
          busy={decide.busy}
          onType={decide.hold}
          onSubmit={(note) => decide(CHECKPOINT_OPTION.answer, note)}
        />
      )}
      <div className="appr-acts ck-foot">
        <ClarifyFoot approval={approval} decide={decide} />
      </div>
    </div>
  );
}

export function ClarifyBody({ approval, decide }: BodyProps) {
  if (approval.payload.checkpoint.questions.length > 0) {
    return <QuestionsBody approval={approval} decide={decide} />;
  }
  return <ChoicesBody approval={approval} decide={decide} />;
}
