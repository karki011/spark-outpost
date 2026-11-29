import type { ComponentProps, ReactNode } from 'react';
import type { CheckpointQuestion } from '@spark-outpost/contracts';
import { CheckIcon, PenIcon } from '../../ui/icons.tsx';
import {
  choosePick,
  pickView,
  quickPicks,
  takesText,
  togglePick,
  typeAnswer,
  type QuestionAnswer,
} from './checkpoint-model.ts';

export const ASK_ROW = 'data-ask-row';

export function AnswerBox({ className, ...props }: ComponentProps<'textarea'>) {
  return <textarea className={`ck-box ${className ?? ''}`} rows={1} {...props} />;
}

interface PanelProps {
  id: string;
  question: CheckpointQuestion;
  number: number;
  total: number;
  answer: QuestionAnswer;
  guessLabel: string;
  flagged: boolean;
  actions: ReactNode;
  onAnswer(answer: QuestionAnswer, picked: boolean): void;
}

function Tag({ children }: { children: string }) {
  return (
    <>
      {' '}
      <span className="ask-tag">{children}</span>
    </>
  );
}

function keepChecked() {
  return undefined;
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
          onClick={single ? () => onAnswer(choosePick(pick), true) : undefined}
          onChange={single ? keepChecked : () => onAnswer(togglePick(answer, pick, question), true)}
        />
        <span className="ask-cap" aria-hidden="true">
          {picked ? <CheckIcon className="ask-cap-check" /> : index + 1}
        </span>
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
      </label>
    );
  });
}

export function QuestionPanel(props: PanelProps) {
  const { id, question, number, total, answer, flagged, actions, onAnswer } = props;
  const single = question.pick === 'one';
  const hasPicks = quickPicks(question).length > 0;
  const own = hasPicks ? 'Something else' : 'Your answer';
  return (
    <div className="ask-q" role="group" aria-label={`Question ${number} of ${total}`}>
      <p id={`${id}-q`} className="ask-q-text">
        {question.question}
      </p>
      {hasPicks && !single && (
        <p id={`${id}-any`} className="ask-any">
          Choose any that apply
        </p>
      )}
      {flagged && (
        <p className="ask-note" role="status">
          Answer this to send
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
      <div className="ask-last">
        {takesText(question) && (
          <label className="ask-own">
            <span className="ask-cap" aria-hidden="true">
              <PenIcon />
            </span>
            <AnswerBox
              className="ask-answer"
              aria-label={own}
              aria-describedby={`${id}-hint`}
              placeholder={own}
              value={answer.text}
              {...{ [ASK_ROW]: 'answer' }}
              onChange={(event) =>
                onAnswer(typeAnswer(answer, event.target.value, question), false)
              }
            />
          </label>
        )}
        <div className="appr-acts ck-foot">{actions}</div>
      </div>
      <span id={`${id}-hint`} className="sr-only">
        {question.default ? 'Leave it empty to go with the best guess. ' : ''}Arrow keys move
        between answers, Space or a number key picks one, Enter continues.
      </span>
    </div>
  );
}
