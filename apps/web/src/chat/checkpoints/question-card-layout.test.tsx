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

function card(overrides: Partial<Approval> = {}): CheckpointApproval {
  const base = checkpoint(
    { kind: 'clarify', agent: 'Claude', question: QUESTION, questions: formQuestions(deploy) },
    {
      options: [
        { optionId: CHECKPOINT_OPTION.answer, name: 'Send', kind: 'allow_once' },
        { optionId: CHECKPOINT_OPTION.finish, name: 'Skip', kind: 'reject_once' },
      ],
      ...overrides,
    },
  );
  const approval = { ...base, payload: { ...base.payload, form: deploy } };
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

const send = () => screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement;

describe('a waiting question card', () => {
  it('shows the question as text above the answers, never as an answer', () => {
    shown(card());
    const group = screen.getByRole('radiogroup', { name: QUESTION });
    expect(within(group).getAllByRole('radio')).toHaveLength(2);
    expect(within(group).queryByText(QUESTION)).toBeNull();
    const question = screen.getByText(QUESTION);
    expect(question.tagName).toBe('P');
    expect(question.closest('label')).toBeNull();
    expect(screen.getByRole('group', { name: 'Claude has a question' })).toBeTruthy();
    expect(screen.getByText('Deploy').className).toBe('ask-chip');
  });

  it('names each answer without its Recommended suffix and describes it', () => {
    render(<QuestionsBody approval={card()} decide={decider()} />);
    const recommended = screen.getByRole('radio', { name: 'Not yet Recommended' });
    expect(screen.getByText('Recommended').className).toBe('ask-tag');
    expect(recommended.closest('label')?.textContent).not.toContain('(Recommended)');
    const described = recommended.getAttribute('aria-describedby')!;
    expect(document.getElementById(described)?.textContent).toBe('Keep the change local.');
    expect(screen.getByRole('radio', { name: 'Deploy to alfa' })).toBeTruthy();
  });

  it('keeps Send off until an answer is picked or typed, and sends the full label', () => {
    const sent = vi.fn();
    render(<QuestionsBody approval={card()} decide={decider(sent)} />);
    expect(send().disabled).toBe(true);
    fireEvent.keyDown(screen.getAllByRole('radio')[0]!, { key: 'Enter' });
    expect(sent).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('radio', { name: 'Not yet Recommended' }));
    expect(send().disabled).toBe(false);
    fireEvent.click(send());
    expect(sent).toHaveBeenCalledWith(CHECKPOINT_OPTION.answer, expect.any(String), [
      { picks: ['Not yet (Recommended)'], text: '' },
    ]);
  });

  it('takes a typed answer in a labelled field, which clears the picked answer', () => {
    const sent = vi.fn();
    render(<QuestionsBody approval={card()} decide={decider(sent)} />);
    const picked = screen.getByRole('radio', { name: 'Deploy to alfa' }) as HTMLInputElement;
    fireEvent.click(picked);
    const own = screen.getByRole('textbox', { name: 'Something else' });
    expect(own.tagName).toBe('TEXTAREA');
    fireEvent.change(own, { target: { value: 'Run it locally' } });
    expect(picked.checked).toBe(false);
    fireEvent.keyDown(own, { key: 'Enter', shiftKey: true });
    expect(sent).not.toHaveBeenCalled();
    fireEvent.keyDown(own, { key: 'Enter' });
    expect(sent).toHaveBeenCalledWith(CHECKPOINT_OPTION.answer, expect.any(String), [
      { picks: [], text: 'Run it locally' },
    ]);
  });

  it('leaves number keys to the typed answer', () => {
    render(<QuestionsBody approval={card()} decide={decider()} />);
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Something else' }), { key: '2' });
    expect(screen.queryAllByRole('radio', { checked: true })).toHaveLength(0);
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
