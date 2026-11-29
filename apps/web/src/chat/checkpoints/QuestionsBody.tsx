import './ask-card.css';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { CHECKPOINT_OPTION } from '@spark-outpost/contracts';
import { BackIcon, ChevronIcon } from '../../ui/icons.tsx';
import { usePaneId } from '../split/chat-pane.ts';
import type { Decide } from './card-parts.tsx';
import { askKeyAction, type AskTarget } from './ask-keys.ts';
import { ClarifyFoot, holdOnField } from './clarify-parts.tsx';
import {
  answerText,
  choosePick,
  clarifyAnswer,
  firstAnswer,
  NO_ANSWER,
  quickPicks,
  sendBlocker,
  togglePick,
  type CheckpointApproval,
  type QuestionAnswer,
} from './checkpoint-model.ts';
import { ASK_ROW, QuestionPanel } from './QuestionPanel.tsx';

const TARGETS: readonly AskTarget[] = ['option', 'radio', 'answer'];

function askTarget(target: EventTarget): AskTarget {
  if (!(target instanceof HTMLElement)) return 'other';
  const row = target.getAttribute(ASK_ROW);
  return TARGETS.find((known) => known === row) ?? 'other';
}

function caretAtStart(target: EventTarget): boolean {
  return (
    target instanceof HTMLTextAreaElement &&
    target.selectionStart === 0 &&
    target.selectionEnd === 0
  );
}

function checkNextRadio(from: HTMLInputElement, by: number): boolean {
  const group = from.closest('[role="radiogroup"]');
  if (!group) return false;
  const radios = [...group.querySelectorAll<HTMLInputElement>('input[type="radio"]')];
  const at = radios.indexOf(from);
  const next = radios[(at + by + radios.length) % radios.length];
  if (!next) return false;
  next.focus();
  next.click();
  return true;
}

function moveFocus(form: HTMLFormElement, from: EventTarget, by: number): boolean {
  if (from instanceof HTMLInputElement && from.type === 'radio') return checkNextRadio(from, by);
  const rows = [...form.querySelectorAll<HTMLElement>(`[${ASK_ROW}]`)];
  const next = rows[rows.indexOf(from as HTMLElement) + by];
  next?.focus();
  return next !== undefined;
}

const FIRST_STOP = `[${ASK_ROW}]:not([tabindex="-1"])`;

export function guessLabel(agent: string | null): string {
  return `${agent ?? 'Spark'}’s best guess`;
}

function Pager({ active, total, go }: { active: number; total: number; go(index: number): void }) {
  return (
    <div className="ask-pager">
      <button
        type="button"
        className="ask-page"
        aria-label="Previous question"
        disabled={active === 0}
        onClick={() => go(active - 1)}
      >
        <BackIcon />
      </button>
      <span className="ask-page-n" aria-live="polite">
        {active + 1} of {total}
      </span>
      <button
        type="button"
        className="ask-page"
        aria-label="Next question"
        disabled={active === total - 1}
        onClick={() => go(active + 1)}
      >
        <ChevronIcon />
      </button>
    </div>
  );
}

export function QuestionsBody({
  approval,
  decide,
}: {
  approval: CheckpointApproval;
  decide: Decide;
}) {
  const checkpoint = approval.payload.checkpoint;
  const questions = checkpoint.questions;
  const [answers, setAnswers] = useState<QuestionAnswer[]>(() => questions.map(firstAnswer));
  const [active, setActive] = useState(0);
  const [missing, setMissing] = useState<number | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const focusActive = useRef(false);
  const arrowing = useRef(false);
  const baseId = usePaneId(`ask-${approval.id}`);
  const total = questions.length;
  const last = total - 1;
  const shown = questions[active]!;
  const given = answers[active] ?? NO_ANSWER;
  const asked = approval.payload.form;
  const sending = missing !== null || active === last;

  useEffect(() => {
    if (!focusActive.current) return;
    focusActive.current = false;
    form.current?.querySelector<HTMLElement>(FIRST_STOP)?.focus();
  }, [active, missing]);

  const go = (index: number) => {
    if (index === active || index < 0 || index > last) return;
    decide.hold();
    focusActive.current = true;
    setActive(index);
  };
  const send = (next: readonly QuestionAnswer[]) => {
    if (decide.busy) return;
    const blocker = sendBlocker(questions, next, asked);
    if (blocker !== null) {
      focusActive.current = true;
      setMissing(blocker);
      setActive(blocker);
      return;
    }
    const reply = clarifyAnswer(questions, next, '');
    if (!asked) return decide(CHECKPOINT_OPTION.answer, reply);
    const sent = next.map((answer) => ({ picks: [...answer.picks], text: answer.text }));
    decide(CHECKPOINT_OPTION.answer, reply || undefined, sent);
  };
  const onward = (next: readonly QuestionAnswer[]) => {
    if (sending) send(next);
    else go(active + 1);
  };
  const change = (value: QuestionAnswer, picked: boolean) => {
    decide.hold();
    const next = answers.map((old, at) => (at === active ? value : old));
    setAnswers(next);
    if (picked && shown.pick === 'one' && !arrowing.current) onward(next);
  };
  const pick = (index: number) => {
    const picked = quickPicks(shown)[index];
    if (!picked) return false;
    const single = shown.pick === 'one';
    change(single ? choosePick(picked) : togglePick(given, picked, shown), true);
    return true;
  };
  const keys = (event: KeyboardEvent<HTMLFormElement>) => {
    const action = askKeyAction({
      key: event.key,
      shift: event.shiftKey,
      modifier: event.metaKey || event.ctrlKey || event.altKey,
      composing: event.nativeEvent.isComposing,
      target: askTarget(event.target),
      caretAtStart: caretAtStart(event.target),
      paged: total > 1,
    });
    if (!action) return;
    if (action.kind === 'move') {
      arrowing.current = true;
      if (moveFocus(event.currentTarget, event.target, action.by)) event.preventDefault();
      arrowing.current = false;
      return;
    }
    if (action.kind === 'pick') {
      if (pick(action.index)) event.preventDefault();
      return;
    }
    event.preventDefault();
    if (action.kind === 'page') go(active + action.by);
    else if (action.kind === 'onward') onward(answers);
    else send(answers);
  };
  const answered = answerText(shown, given) !== '';
  const sendable = active === last && total > 1 && sendBlocker(questions, answers, asked) === null;
  const stepButton = answered || sendable || (shown.pick !== 'one' && quickPicks(shown).length > 0);

  return (
    <form
      ref={form}
      className="ck-questions"
      onFocus={holdOnField(decide.hold)}
      onKeyDown={keys}
      onSubmit={(event) => {
        event.preventDefault();
        onward(answers);
      }}
    >
      {total > 1 && <Pager active={active} total={total} go={go} />}
      <QuestionPanel
        key={active}
        id={`${baseId}-${active}`}
        question={shown}
        number={active + 1}
        total={total}
        answer={given}
        guessLabel={guessLabel(checkpoint.agent)}
        flagged={missing === active && !answered}
        onAnswer={change}
        actions={
          <>
            {stepButton && (
              <button type="submit" className="btn line sm" disabled={decide.busy}>
                {sending ? 'Send' : 'Next'}
              </button>
            )}
            <ClarifyFoot approval={approval} decide={decide} />
          </>
        }
      />
    </form>
  );
}
