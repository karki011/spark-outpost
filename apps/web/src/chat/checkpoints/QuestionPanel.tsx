import type { ComponentProps } from 'react';
import type { CheckpointQuestion } from '@spark-outpost/contracts';
import {
  answerText,
  choosePick,
  pickView,
  quickPicks,
  shownAnswer,
  takesText,
  togglePick,
  typeAnswer,
  type QuestionAnswer,
} from './checkpoint-model.ts';

export const ASK_ROW = 'data-ask-row';

export function AnswerBox({ className, ...props }: ComponentProps<'textarea'>) {
  return <textarea className={`inp ck-box ${className ?? ''}`} rows={1} {...props} />;
}

interface QuestionProps {
  question: CheckpointQuestion;
  number: number;
  total: number;
  answer: QuestionAnswer;
}

interface PanelProps extends QuestionProps {
  id: string;
  guessLabel: string;
  onAnswer(answer: QuestionAnswer): void;
}

function Tag({ children }: { children: string }) {
  return (
    <>
      {' '}
      <span className="ask-tag">{children}</span>
    </>
  );
}

function OptionRows({ id, question, answer, guessLabel, onAnswer }: PanelProps) {
  const single = question.pick === 'one';
  const picks = quickPicks(question);
  const chosen = picks.findIndex((pick) => answer.picks.includes(pick));
  const tabStop = chosen === -1 ? 0 : chosen;
  return picks.map((pick, index) => {
    const picked = answer.picks.includes(pick);
    const view = pickView(question, pick);
    const nameId = `${id}-o${index}`;
    const detailId = `${nameId}-d`;
    return (
      <label key={pick} className={picked ? 'ask-opt picked' : 'ask-opt'}>
        <input
          type={single ? 'radio' : 'checkbox'}
          name={single ? id : undefined}
          className="ask-input"
          checked={picked}
          tabIndex={single && index !== tabStop ? -1 : 0}
          aria-labelledby={nameId}
          aria-describedby={view.description ? detailId : undefined}
          {...{ [ASK_ROW]: single ? 'radio' : 'option' }}
          onChange={() => onAnswer(single ? choosePick(pick) : togglePick(answer, pick, question))}
        />
        <span className="ask-opt-body">
          <span id={nameId} className="ask-opt-name">
            <span className="ask-opt-text">{view.label}</span>
            {view.recommended && <Tag>Recommended</Tag>}
            {pick === question.default && <Tag>{guessLabel}</Tag>}
          </span>
          {view.description && (
            <span id={detailId} className="ask-opt-detail">
              {view.description}
            </span>
          )}
        </span>
        <kbd className="ask-key" aria-hidden="true">
          {index + 1}
        </kbd>
      </label>
    );
  });
}

function ownWords(question: CheckpointQuestion): { label: string; placeholder: string } {
  if (quickPicks(question).length === 0) {
    return { label: 'Your answer', placeholder: 'Type your answer' };
  }
  return { label: 'Something else', placeholder: 'Type your own answer' };
}

export function QuestionPanel(props: PanelProps) {
  const { id, question, number, total, answer, onAnswer } = props;
  const single = question.pick === 'one';
  const hasPicks = quickPicks(question).length > 0;
  const own = ownWords(question);
  const typed = answer.text.trim() !== '';
  return (
    <div className="ask-q" role="group" aria-label={`Question ${number} of ${total}`}>
      {(question.header || total > 1) && (
        <p className="ask-q-top">
          {total > 1 && (
            <span className="ask-n" aria-hidden="true">
              {number}
            </span>
          )}
          {question.header && <b className="ask-chip">{question.header}</b>}
        </p>
      )}
      <p id={`${id}-q`} className="ask-q-text">
        {question.question}
      </p>
      {hasPicks && !single && (
        <p id={`${id}-any`} className="ask-any">
          Choose any that apply
        </p>
      )}
      {hasPicks && (
        <div
          className="ask-opts"
          role={single ? 'radiogroup' : 'group'}
          aria-labelledby={`${id}-q`}
          aria-describedby={single ? undefined : `${id}-any`}
        >
          <OptionRows {...props} />
        </div>
      )}
      {takesText(question) && (
        <div className={typed ? 'ask-own typed' : 'ask-own'}>
          <label htmlFor={`${id}-own`} className="ask-own-label">
            {own.label}
          </label>
          <AnswerBox
            id={`${id}-own`}
            className="ask-answer"
            aria-describedby={`${id}-hint`}
            placeholder={own.placeholder}
            value={answer.text}
            {...{ [ASK_ROW]: 'answer' }}
            onChange={(event) => onAnswer(typeAnswer(answer, event.target.value, question))}
          />
        </div>
      )}
      <span id={`${id}-hint`} className="sr-only">
        {question.default ? 'Leave it empty to go with the best guess. ' : ''}Arrow keys move
        between answers, Space or a number key picks one, Enter continues.
      </span>
    </div>
  );
}

function givenLine(question: CheckpointQuestion, given: string): string {
  if (given) return `Your answer: ${given}`;
  return question.default ? `Best guess: ${question.default}` : 'Not answered yet';
}

export function QuestionLine({
  question,
  number,
  total,
  answer,
  onOpen,
}: QuestionProps & { onOpen(): void }) {
  const given = shownAnswer(question, answerText(question, answer));
  return (
    <button
      type="button"
      className="ask-line"
      aria-expanded={false}
      aria-label={`Question ${number} of ${total}: ${question.question} ${givenLine(question, given)}`}
      onClick={onOpen}
    >
      <span className="ask-n" aria-hidden="true">
        {number}
      </span>
      <span className="ask-line-q">{question.question}</span>
      {given ? (
        <b className="ask-line-a">{given}</b>
      ) : (
        <span className="ask-line-a">
          {question.default ? `Best guess: ${question.default}` : 'Not answered yet'}
        </span>
      )}
    </button>
  );
}
