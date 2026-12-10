// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CHECKPOINT_OPTION, type Approval, type Run } from '@spark-outpost/contracts';
import { checkpoint } from '../../crew/test-orchestration.ts';
import { ApprovalCard } from '../approvals/ApprovalCard.tsx';
import { CheckpointCard } from '../checkpoints/CheckpointCard.tsx';
import { isCheckpoint } from '../checkpoints/checkpoint-model.ts';
import { ComposerStatus } from './ComposerStatus.tsx';
import { StatusContext } from './status-context.ts';
import { createStatusStore, type StatusStore } from './status-store.ts';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

beforeAll(() => {
  Element.prototype.scrollIntoView = () => undefined;
});

const questions = checkpoint(
  {
    kind: 'clarify',
    question: 'A few questions first',
    agent: 'Pip',
    questions: [
      { question: 'Which report?', options: ['Spend', 'Usage'], default: 'Spend' },
      { question: 'Which period?', options: [], default: 'This month' },
    ],
    autoOption: CHECKPOINT_OPTION.useDefaults,
  },
  {
    id: '00000000-0000-4000-8000-0000000000d1',
    createdAt: '2026-09-26T10:00:00.000Z',
    options: [
      { optionId: CHECKPOINT_OPTION.answer, name: 'Answer in your own words', kind: 'allow_once' },
      {
        optionId: CHECKPOINT_OPTION.useDefaults,
        name: 'Go with my best guesses',
        kind: 'allow_once',
      },
      { optionId: CHECKPOINT_OPTION.stop, name: 'Stop', kind: 'reject_once' },
    ],
  },
);

const GREP = "git grep -l -i 'AI_USER' -- apps/web/src packages/contracts/src";

const command: Approval = {
  id: '00000000-0000-4000-8000-0000000000d2',
  runId: '00000000-0000-4000-8000-000000000001',
  toolCallId: 'call_1',
  kind: 'execute',
  title: GREP,
  payload: { command: GREP, cwd: '/work', paths: [], diffs: [], truncated: false },
  payloadHash: 'sha256:abc',
  options: [
    { optionId: 'yes', name: 'Yes', kind: 'allow_once' },
    { optionId: 'no', name: 'No', kind: 'reject_once' },
  ],
  status: 'pending',
  reason: 'Commands always ask',
  decisionOptionId: null,
  scope: null,
  decidedBy: null,
  decidedAt: null,
  createdAt: '2026-09-26T10:01:00.000Z',
};

const RUN_ID = '00000000-0000-4000-8000-000000000001';

function run(status: Run['status']): Run {
  return {
    id: RUN_ID,
    status,
    startedAt: '2026-09-26T10:00:00.000Z',
    finishedAt: status === 'succeeded' ? '2026-09-26T10:02:14.000Z' : null,
  } as Run;
}

function Card({ approval }: { approval: Approval }) {
  return isCheckpoint(approval) ? (
    <CheckpointCard approval={approval} />
  ) : (
    <ApprovalCard approval={approval} provider="claude" repo={null} />
  );
}

interface ChatProps {
  store: StatusStore;
  approvals: Approval[];
  runs?: Run[];
  active?: string | null;
  queued?: number;
}

function Chat({ store, approvals, runs = [], active = null, queued = 0 }: ChatProps) {
  return (
    <StatusContext value={store}>
      <div data-testid="thread">
        {approvals.map((approval) => (
          <Card key={approval.id} approval={approval} />
        ))}
      </div>
      <ComposerStatus
        store={store}
        runs={runs}
        activeRunId={active}
        provider="claude"
        queued={queued}
      />
      <div className="composer">
        <textarea aria-label="Message" />
      </div>
    </StatusContext>
  );
}

function show(props: Omit<ChatProps, 'store'>) {
  const client = new QueryClient();
  const store = createStatusStore();
  const view = render(
    <QueryClientProvider client={client}>
      <Chat store={store} {...props} />
    </QueryClientProvider>,
  );
  return {
    store,
    rerender: (next: Omit<ChatProps, 'store'>) =>
      view.rerender(
        <QueryClientProvider client={client}>
          <Chat store={store} {...next} />
        </QueryClientProvider>,
      ),
  };
}

const status = () => document.querySelector('.cstatus') as HTMLElement;
const thread = () => screen.getByTestId('thread');
const frames = () =>
  act(async () => {
    for (let frame = 0; frame < 3; frame += 1) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
  });

describe('waiting for you', () => {
  it('sums up one waiting approval in one line and keeps the card in the thread', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] });
    show({ approvals: [command] });
    const line = within(status()).getByRole('button', { name: /^Waiting for you/ });
    expect(line.textContent).toBe("Waiting for you · approve git grep -l -i 'AI_USER' … Review");
    expect(line.querySelector('code')?.textContent).toBe("git grep -l -i 'AI_USER' …");
    expect(within(thread()).getByRole('group', { name: /^Run .+\?$/ })).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(within(status()).getByRole('status').textContent).toBe(
      "Waiting for you: approve git grep -l -i 'AI_USER' …",
    );
  });

  it('keeps the count of queued messages on the waiting line', () => {
    show({ approvals: [command], queued: 3 });
    const line = status().querySelector('.cs-line')!;
    expect(line.querySelector('.cs-queued')?.textContent).toBe('3 queued');
  });

  it('shows the full command on hover', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    show({ approvals: [command] });
    const line = within(status()).getByRole('button', { name: /^Waiting for you/ });
    fireEvent.pointerEnter(line, { pointerType: 'mouse' });
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(screen.getByRole('tooltip').textContent).toContain(GREP);
  });

  it('jumps to the card and focuses its first answer', async () => {
    show({ approvals: [questions, command] });
    fireEvent.click(within(status()).getByRole('button', { name: /^Waiting for you 2 things/ }));
    const list = within(status()).getByRole('list', { name: 'Waiting for you' });
    const items = within(list).getAllByRole('button');
    expect(items.map((item) => item.textContent)).toEqual([
      'questions: Which report? +1',
      "approve git grep -l -i 'AI_USER' …",
    ]);
    fireEvent.click(items[1]!);
    await frames();
    expect(document.activeElement?.classList.contains('appr-h')).toBe(true);
    expect(within(status()).queryByRole('list')).toBeNull();
  });

  it('jumps to the oldest waiting card from the keyboard', async () => {
    show({ approvals: [command] });
    screen.getByRole('textbox', { name: 'Message' }).focus();
    fireEvent.keyDown(window, { key: 'Y', shiftKey: true, ctrlKey: true, metaKey: true });
    await frames();
    expect(document.activeElement?.classList.contains('appr-h')).toBe(true);
  });

  it('does not take focus from the composer when a card arrives', () => {
    const view = show({ approvals: [] });
    const message = screen.getByRole('textbox', { name: 'Message' });
    message.focus();
    view.rerender({ approvals: [questions] });
    expect(document.activeElement).toBe(message);
    expect(status().textContent).toContain('questions: Which report? +1');
  });

  it('clears the line once the card is answered', () => {
    const view = show({ approvals: [questions] });
    view.rerender({
      approvals: [
        {
          ...questions,
          status: 'allowed',
          decidedBy: 'auto',
          decisionOptionId: CHECKPOINT_OPTION.useDefaults,
          autoContinueAt: '2026-09-26T10:00:10.000Z',
        },
      ],
    });
    const card = within(thread()).getByRole('group', { name: /Pip has questions/ });
    expect(card.textContent).toContain('Went with the best guesses after 10s.');
    expect(status().dataset.state).toBe('idle');
  });
});

describe('when a turn ends', () => {
  it('announces Done with the run time without showing a line', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] });
    const view = show({ approvals: [], runs: [run('running')], active: RUN_ID });
    view.rerender({ approvals: [], runs: [run('succeeded')], active: null });
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(status().dataset.state).toBe('idle');
    expect(within(status()).getByRole('status').textContent).toBe('Done after 2m 14s');
  });

  it('leaves running work to the band and shows no line while a turn runs', () => {
    const view = show({ approvals: [], runs: [run('running')], active: RUN_ID });
    act(() =>
      view.store.report({
        id: RUN_ID,
        name: 'Claude',
        provider: 'claude',
        kind: 'agent',
        working: true,
        step: 'Edit `table.tsx`',
      }),
    );
    expect(status().dataset.state).toBe('idle');
    expect(status().querySelector('.cs-wrap')).toBeNull();
    expect(within(status()).getByRole('status').textContent).toBe('');
  });
});

describe('clarify questions', () => {
  it('shows one question at a time with its best guess and quick answers', () => {
    show({ approvals: [questions] });
    const card = within(thread()).getByRole('group', { name: /Pip has questions/ });
    expect(card.textContent).toContain('1 of 2');
    expect(card.textContent).toContain('Spend Pip’s best guess');
    expect(card.textContent).not.toContain('Which period?');
    const usage = within(card).getByRole('checkbox', { name: 'Usage' }) as HTMLInputElement;
    fireEvent.click(usage);
    const spend = within(card).getByRole('checkbox', { name: /^Spend/ }) as HTMLInputElement;
    fireEvent.click(spend);
    expect(usage.checked).toBe(true);
    expect(spend.checked).toBe(true);
    expect(within(card).getByRole('group', { name: 'Which report?' })).toBeTruthy();
    fireEvent.click(within(card).getByRole('button', { name: 'Next' }));
    expect(card.textContent).toContain('2 of 2');
    expect(card.textContent).toContain('Which period?');
    expect(within(card).getByRole('button', { name: 'Go with my best guesses' })).toBeTruthy();
    expect(within(card).getByRole('button', { name: 'Stop' })).toBeTruthy();
  });
});
