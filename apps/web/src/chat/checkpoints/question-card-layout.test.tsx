// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CHECKPOINT_OPTION,
  formQuestions,
  type AgentForm,
  type Approval,
} from '@spark-outpost/contracts';
import { checkpoint } from '../../crew/test-orchestration.ts';
import { CheckpointCard } from './CheckpointCard.tsx';
import type { Decide } from './card-parts.tsx';
import { isCheckpoint, type CheckpointApproval } from './checkpoint-model.ts';
import { QuestionsBody } from './QuestionsBody.tsx';

afterEach(cleanup);

const QUESTION = 'Deploy this branch to alfa now, or hold off until you have read the diff?';

const deploy: AgentForm = {
  message: QUESTION,
  fields: [
    {
      key: 'question_0',
      kind: 'one',
      question: QUESTION,
      header: 'Deploy',
      options: [
        {
          value: 'Not yet (Recommended)',
          label: 'Not yet (Recommended)',
          description: 'Keep the change local.',
        },
        { value: 'Deploy to alfa', label: 'Deploy to alfa', description: 'Run the deploy now.' },
      ],
      required: false,
      noteKey: 'question_0_custom',
      otherValue: null,
      minimum: null,
      maximum: null,
      minLength: null,
      maxLength: null,
      minItems: null,
      maxItems: null,
      default: null,
    },
  ],
};

const first = deploy.fields[0]!;

const three: AgentForm = {
  message: 'Please answer the following questions.',
  fields: [
    first,
    {
      ...first,
      key: 'question_1',
      kind: 'many',
      question: 'Which checks should run?',
      header: 'Checks',
      noteKey: 'question_1_custom',
      options: [
        { value: 'Lint', label: 'Lint' },
        { value: 'Types', label: 'Types' },
      ],
    },
    {
      ...first,
      key: 'question_2',
      question: 'Who should hear about it?',
      header: 'Notify',
      noteKey: 'question_2_custom',
      options: [
        { value: 'Nobody', label: 'Nobody' },
        { value: 'The team', label: 'The team' },
      ],
    },
  ],
};

function needing(index: number): AgentForm {
  return {
    ...three,
    fields: three.fields.map((field, at) => (at === index ? { ...field, required: true } : field)),
  };
}

function card(overrides: Partial<Approval> = {}, asked: AgentForm = deploy): CheckpointApproval {
  const base = checkpoint(
    { kind: 'clarify', agent: 'Claude', question: QUESTION, questions: formQuestions(asked) },
    {
      options: [
        { optionId: CHECKPOINT_OPTION.answer, name: 'Send', kind: 'allow_once' },
        { optionId: CHECKPOINT_OPTION.finish, name: 'Skip', kind: 'reject_once' },
      ],
      ...overrides,
    },
  );
  const approval = { ...base, payload: { ...base.payload, form: asked } };
  if (!isCheckpoint(approval)) throw new Error('not a checkpoint');
  return approval;
}

function decider(sent = vi.fn()): Decide {
  return Object.assign(sent, { busy: false, countdown: null, hold: () => undefined });
}

function shown(approval: CheckpointApproval) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <CheckpointCard approval={approval} />
    </QueryClientProvider>,
  );
}

const radio = (name: string | RegExp) => screen.getByRole('radio', { name }) as HTMLInputElement;
const box = (name: string | RegExp) => screen.getByRole('checkbox', { name }) as HTMLInputElement;
const own = () => screen.getByRole('textbox', { name: 'Something else' });
const step = (number: number) => screen.queryByRole('group', { name: `Question ${number} of 3` });

describe('a waiting question card', () => {
  it('shows the question as text above the answers, never as an answer', () => {
    shown(card());
    const group = screen.getByRole('radiogroup', { name: QUESTION });
    expect(within(group).getAllByRole('radio')).toHaveLength(2);
    expect(within(group).queryByText(QUESTION)).toBeNull();
    expect(screen.getByText(QUESTION).closest('label')).toBeNull();
    expect(screen.getByRole('group', { name: 'Claude has a question' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Next question' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Send' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Skip' })).toBeTruthy();
  });

  it('names each answer without its Recommended suffix and describes it', () => {
    render(<QuestionsBody approval={card()} decide={decider()} />);
    const recommended = radio('Not yet Recommended');
    expect(recommended.closest('label')?.textContent).not.toContain('(Recommended)');
    const described = recommended.getAttribute('aria-describedby')!;
    expect(document.getElementById(described)?.textContent).toBe('Keep the change local.');
    expect(radio('Deploy to alfa')).toBeTruthy();
  });

  it('sends a single question the moment an answer is clicked, with the full label', () => {
    const sent = vi.fn();
    render(<QuestionsBody approval={card()} decide={decider(sent)} />);
    fireEvent.click(radio('Not yet Recommended'));
    expect(sent).toHaveBeenCalledWith(CHECKPOINT_OPTION.answer, expect.any(String), [
      { picks: ['Not yet (Recommended)'], text: '' },
    ]);
  });

  it('moves with the arrow keys without sending, then sends on Enter', () => {
    const sent = vi.fn();
    render(<QuestionsBody approval={card()} decide={decider(sent)} />);
    radio('Not yet Recommended').focus();
    fireEvent.keyDown(radio('Not yet Recommended'), { key: 'ArrowDown' });
    expect(radio('Deploy to alfa').checked).toBe(true);
    expect(sent).not.toHaveBeenCalled();
    fireEvent.keyDown(radio('Deploy to alfa'), { key: 'Enter' });
    expect(sent).toHaveBeenCalledWith(CHECKPOINT_OPTION.answer, expect.any(String), [
      { picks: ['Deploy to alfa'], text: '' },
    ]);
  });

  it('shows Send once an answer is typed; Shift+Enter is a new line and Enter sends', () => {
    const sent = vi.fn();
    render(<QuestionsBody approval={card()} decide={decider(sent)} />);
    expect(own().tagName).toBe('TEXTAREA');
    fireEvent.keyDown(own(), { key: '2' });
    expect(screen.queryAllByRole('radio', { checked: true })).toHaveLength(0);
    fireEvent.change(own(), { target: { value: 'Run it locally' } });
    expect(screen.getByRole('button', { name: 'Send' })).toBeTruthy();
    fireEvent.keyDown(own(), { key: 'Enter', shiftKey: true });
    expect(sent).not.toHaveBeenCalled();
    fireEvent.keyDown(own(), { key: 'Enter' });
    expect(sent).toHaveBeenCalledWith(CHECKPOINT_OPTION.answer, expect.any(String), [
      { picks: [], text: 'Run it locally' },
    ]);
  });

  it('says what is missing when nothing is answered', () => {
    const sent = vi.fn();
    render(<QuestionsBody approval={card()} decide={decider(sent)} />);
    fireEvent.keyDown(radio('Not yet Recommended'), { key: 'Enter' });
    expect(sent).not.toHaveBeenCalled();
    expect(screen.getByRole('status').textContent).toBe('Answer this to send');
  });
});

describe('a card with several questions', () => {
  it('shows one question at a time and moves on when a single answer is picked', () => {
    const sent = vi.fn();
    render(<QuestionsBody approval={card({}, three)} decide={decider(sent)} />);
    expect(step(1)).toBeTruthy();
    expect(screen.getByText('1 of 3').getAttribute('aria-live')).toBe('polite');
    expect(screen.queryByText('Which checks should run?')).toBeNull();
    expect(
      (screen.getByRole('button', { name: 'Previous question' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    fireEvent.click(radio('Deploy to alfa'));
    expect(step(2)).toBeTruthy();
    expect(screen.queryByText(QUESTION)).toBeNull();
    expect(sent).not.toHaveBeenCalled();
  });

  it('waits for Next on a choose-any question and sends from the last answer', () => {
    const sent = vi.fn();
    render(<QuestionsBody approval={card({}, three)} decide={decider(sent)} />);
    fireEvent.keyDown(radio('Deploy to alfa'), { key: '2' });
    fireEvent.click(box('Lint'));
    fireEvent.click(box('Types'));
    expect(step(2)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(step(3)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Send' })).toBeTruthy();
    fireEvent.click(radio('The team'));
    expect(sent).toHaveBeenCalledWith(CHECKPOINT_OPTION.answer, expect.any(String), [
      { picks: ['Deploy to alfa'], text: '' },
      { picks: ['Lint', 'Types'], text: '' },
      { picks: ['The team'], text: '' },
    ]);
  });

  it('keeps every answer when paging back and forward with the buttons and arrow keys', () => {
    render(<QuestionsBody approval={card({}, three)} decide={decider()} />);
    fireEvent.click(radio('Not yet Recommended'));
    fireEvent.click(box('Types'));
    fireEvent.change(own(), { target: { value: 'e2e' } });
    fireEvent.keyDown(own(), { key: 'ArrowLeft' });
    expect(step(2)).toBeTruthy();
    fireEvent.keyDown(box('Types'), { key: 'ArrowLeft' });
    expect(step(1)).toBeTruthy();
    expect(radio('Not yet Recommended').checked).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Next question' }));
    expect(box('Types').checked).toBe(true);
    expect(box('Lint').checked).toBe(false);
    expect((own() as HTMLTextAreaElement).value).toBe('e2e');
    fireEvent.keyDown(box('Types'), { key: 'ArrowRight' });
    expect(step(3)).toBeTruthy();
    expect(
      (screen.getByRole('button', { name: 'Next question' }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it('sends with a question left unanswered when the form does not require it', () => {
    const sent = vi.fn();
    render(<QuestionsBody approval={card({}, three)} decide={decider(sent)} />);
    fireEvent.click(screen.getByRole('button', { name: 'Next question' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next question' }));
    fireEvent.click(radio('Nobody'));
    expect(sent).toHaveBeenCalledWith(CHECKPOINT_OPTION.answer, expect.any(String), [
      { picks: [], text: '' },
      { picks: [], text: '' },
      { picks: ['Nobody'], text: '' },
    ]);
  });

  it('jumps back to a required question left unanswered, then sends once it is answered', () => {
    const sent = vi.fn();
    render(<QuestionsBody approval={card({}, needing(0))} decide={decider(sent)} />);
    fireEvent.click(screen.getByRole('button', { name: 'Next question' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next question' }));
    fireEvent.click(radio('Nobody'));
    expect(sent).not.toHaveBeenCalled();
    expect(step(1)).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('Answer this to send');
    fireEvent.click(radio('Deploy to alfa'));
    expect(sent).toHaveBeenCalledWith(CHECKPOINT_OPTION.answer, expect.any(String), [
      { picks: ['Deploy to alfa'], text: '' },
      { picks: [], text: '' },
      { picks: ['Nobody'], text: '' },
    ]);
  });
});

describe('an answered question card', () => {
  it('is the question and the answer, without the Recommended suffix', () => {
    shown(
      card({
        status: 'allowed',
        decisionOptionId: CHECKPOINT_OPTION.answer,
        note: `${QUESTION} → Not yet (Recommended)`,
      }),
    );
    const answered = screen.getByRole('group', { name: QUESTION });
    expect(within(answered).getByRole('status').textContent).toBe('Answered.Not yet');
    expect(within(answered).queryByRole('radio')).toBeNull();
    expect(within(answered).queryByRole('button')).toBeNull();
  });

  it('says Skipped with no answer', () => {
    shown(card({ status: 'denied', decisionOptionId: CHECKPOINT_OPTION.finish }));
    const skipped = screen.getByRole('group', { name: QUESTION });
    expect(within(skipped).getByRole('status').textContent).toBe('Skipped.');
  });
});
