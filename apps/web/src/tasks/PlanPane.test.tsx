// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { PlanDocument } from '@spark-outpost/contracts';
import { PlanPane } from './PlanPane.tsx';
import { showPlan } from './plan-shown.ts';

afterEach(cleanup);

let chats = 0;
let CHAT = '';

beforeEach(() => {
  chats += 1;
  CHAT = `chat-${chats}`;
});

function plan(version: number, overrides: Partial<PlanDocument>): PlanDocument {
  return {
    id: `00000000-0000-4000-8000-00000000000${version}`,
    conversationId: '00000000-0000-4000-8000-0000000000aa',
    taskId: null,
    version,
    status: 'proposed',
    source: 'codex',
    body: `# Plan ${version}`,
    sourceRunId: null,
    sourceMessageId: null,
    approvedAt: null,
    approvedBy: null,
    approvedOption: null,
    approvedCommit: null,
    createdAt: '2026-10-11T03:56:00.000Z',
    ...overrides,
  };
}

const approved = {
  status: 'approved',
  source: 'claude_plan_mode',
  approvedAt: '2026-10-11T03:57:00.000Z',
  approvedBy: 'user',
} as const;

describe('the plan in the Work panel', () => {
  it('names a plan nobody approved as waiting for review, never as agreed', () => {
    render(<PlanPane conversationId={CHAT} plans={{ documents: [plan(1, {})], staleFiles: [] }} />);
    const region = screen.getByRole('region', { name: 'Version 1' });
    expect(region.textContent).toContain('waiting for your review');
    expect(screen.getByRole('heading', { name: 'Plan 1' })).toBeTruthy();
    expect(screen.queryByText('Agreed plan')).toBeNull();
    expect(screen.queryByRole('radiogroup')).toBeNull();
  });

  it('names an approved plan as agreed and says which files changed since', () => {
    render(
      <PlanPane
        conversationId={CHAT}
        plans={{ documents: [plan(1, approved)], staleFiles: ['src/a.ts'] }}
      />,
    );
    const agreed = screen.getByRole('region', { name: 'Agreed plan' });
    expect(agreed.textContent).toContain('Claude plan mode');
    expect(agreed.textContent).toContain('May be out of date: src/a.ts');
  });

  it('shows the draft, and an earlier version read-only from the version switch', () => {
    const draft = { runId: '00000000-0000-4000-8000-0000000000bb', body: '# Draft so far' };
    render(
      <PlanPane
        conversationId={CHAT}
        plans={{ documents: [plan(1, approved)], staleFiles: [], draft }}
      />,
    );
    expect(screen.getByRole('region', { name: 'Draft' }).textContent).toContain(
      'the agent is writing',
    );
    expect(screen.getByRole('heading', { name: 'Draft so far' })).toBeTruthy();

    const versions = screen.getByRole('radiogroup', { name: 'Plan version' });
    expect(versions.querySelector('[aria-checked="true"]')?.textContent).toBe('Draft');
    fireEvent.click(screen.getByRole('radio', { name: 'v1' }));
    expect(screen.getByRole('region', { name: 'Agreed plan' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Plan 1' })).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('keeps the out-of-date note on the agreed plan while a later version waits', () => {
    const documents = [plan(1, approved), plan(2, {})];
    render(<PlanPane conversationId={CHAT} plans={{ documents, staleFiles: ['src/a.ts'] }} />);
    expect(screen.queryByText(/May be out of date/)).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: 'v1' }));
    expect(screen.getByText(/May be out of date: src\/a.ts/)).toBeTruthy();
  });

  it('returns to the plan that waits when its card opens the tab', () => {
    const documents = [plan(1, approved), plan(2, {})];
    render(<PlanPane conversationId={CHAT} plans={{ documents, staleFiles: [] }} />);
    fireEvent.click(screen.getByRole('radio', { name: 'v1' }));
    expect(screen.getByRole('heading', { name: 'Plan 1' })).toBeTruthy();
    act(() => showPlan('another-chat'));
    expect(screen.getByRole('heading', { name: 'Plan 1' })).toBeTruthy();
    act(() => showPlan(CHAT));
    expect(screen.getByRole('region', { name: 'Version 2' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Plan 2' })).toBeTruthy();
  });

  it('keeps the version you picked when a newer one arrives, and opens the one a card names', () => {
    const one = [plan(1, approved)];
    const draft = { runId: '00000000-0000-4000-8000-0000000000bb', body: '# Draft so far' };
    const { rerender } = render(
      <PlanPane conversationId={CHAT} plans={{ documents: one, staleFiles: [], draft }} />,
    );
    fireEvent.click(screen.getByRole('radio', { name: 'v1' }));
    const two = [...one, plan(2, {}), plan(3, {})];
    rerender(<PlanPane conversationId={CHAT} plans={{ documents: two, staleFiles: [] }} />);
    expect(screen.getByRole('heading', { name: 'Plan 1' })).toBeTruthy();
    act(() => showPlan(CHAT, two[1]!.id));
    expect(screen.getByRole('heading', { name: 'Plan 2' })).toBeTruthy();
  });

  it('follows a new version when the one you picked was the newest', () => {
    const two = [plan(1, { status: 'rejected' }), plan(2, {})];
    const { rerender } = render(
      <PlanPane conversationId={CHAT} plans={{ documents: two, staleFiles: [] }} />,
    );
    fireEvent.click(screen.getByRole('radio', { name: 'v1' }));
    fireEvent.click(screen.getByRole('radio', { name: 'v2' }));
    const three = [two[0]!, plan(2, { status: 'rejected' }), plan(3, {})];
    rerender(<PlanPane conversationId={CHAT} plans={{ documents: three, staleFiles: [] }} />);
    expect(screen.getByRole('heading', { name: 'Plan 3' })).toBeTruthy();
  });

  it('follows a new version, not the one a card opened earlier, after you picked the newest', () => {
    const two = [plan(1, { status: 'rejected' }), plan(2, {})];
    const { rerender } = render(
      <PlanPane conversationId={CHAT} plans={{ documents: two, staleFiles: [] }} />,
    );
    act(() => showPlan(CHAT, two[0]!.id));
    expect(screen.getByRole('heading', { name: 'Plan 1' })).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: 'v2' }));
    const three = [two[0]!, plan(2, { status: 'rejected' }), plan(3, {})];
    rerender(<PlanPane conversationId={CHAT} plans={{ documents: three, staleFiles: [] }} />);
    expect(screen.getByRole('heading', { name: 'Plan 3' })).toBeTruthy();
  });

  it('shows the text of the card that opened it until that version has loaded', () => {
    const one = [plan(1, approved)];
    const two = [...one, plan(2, {})];
    const { rerender } = render(
      <PlanPane conversationId={CHAT} plans={{ documents: one, staleFiles: [] }} />,
    );
    act(() => showPlan(CHAT, two[1]!.id, '# Plan on the card'));
    expect(screen.getByRole('region', { name: 'Plan' }).textContent).toContain(
      'waiting for your review',
    );
    expect(screen.getByRole('heading', { name: 'Plan on the card' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Plan 1' })).toBeNull();
    rerender(<PlanPane conversationId={CHAT} plans={{ documents: two, staleFiles: [] }} />);
    expect(screen.getByRole('region', { name: 'Version 2' })).toBeTruthy();
  });

  it('shows the card text even when no plan has loaded at all', () => {
    render(<PlanPane conversationId="empty-chat" plans={{ documents: [], staleFiles: [] }} />);
    expect(screen.getByText('No plan yet.')).toBeTruthy();
    act(() => showPlan('empty-chat', '00000000-0000-4000-8000-000000000009', '# Plan on the card'));
    expect(screen.getByRole('heading', { name: 'Plan on the card' })).toBeTruthy();
  });

  it('says a draft was left behind when its turn ended', () => {
    const draft = {
      runId: '00000000-0000-4000-8000-0000000000bb',
      body: '# Draft so far',
      writing: false,
    };
    render(
      <PlanPane conversationId="another-chat" plans={{ documents: [], staleFiles: [], draft }} />,
    );
    expect(screen.getByRole('region', { name: 'Draft' }).textContent).toContain(
      'the turn ended before the plan was proposed',
    );
  });

  it('never renders HTML written in a plan', () => {
    const body = '# Plan\n\n<img src="x" alt="smuggled">\n\n<button>Run</button>';
    const { container } = render(
      <PlanPane conversationId={CHAT} plans={{ documents: [plan(1, { body })], staleFiles: [] }} />,
    );
    expect(screen.getByRole('heading', { name: 'Plan' })).toBeTruthy();
    expect(container.querySelector('img')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Run' })).toBeNull();
  });

  it('says so when the chat has no plan', () => {
    render(<PlanPane conversationId="quiet-chat" plans={{ documents: [], staleFiles: [] }} />);
    expect(screen.getByText('No plan yet.')).toBeTruthy();
  });
});
