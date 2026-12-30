// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Approval } from '@spark-outpost/contracts';
import { ApprovalCard } from './ApprovalCard.tsx';
import { approval, buttonNames } from './test-approval.ts';

afterEach(cleanup);

function show(shown: Approval, name: RegExp = /^Run pnpm test\?$/) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ApprovalCard approval={shown} provider="claude" agent="Bolt" repo={null} />
    </QueryClientProvider>,
  );
  return screen.getByRole('group', { name });
}

describe('ApprovalCard', () => {
  it('draws a Spark action that ran without a card as one past-tense step line', () => {
    const ran = (
      decidedBy: 'level' | 'user',
      sparkResult: NonNullable<Approval['payload']['sparkResult']> = {
        state: 'done',
        message: 'Linked feature-identity.',
        url: null,
      },
    ): Approval => ({
      ...approval,
      kind: 'spark_action',
      title: 'Link feature-identity?',
      status: 'allowed',
      decisionOptionId: 'confirm',
      decidedBy,
      decidedAt: '2026-11-20T10:00:01.000Z',
      payload: {
        ...approval.payload,
        command: null,
        sparkAction: {
          action: 'link_repo',
          repo: 'feature-identity',
          path: '/Users/me/code/feature-identity',
          displayPath: '~/code/feature-identity',
          origin: null,
          projectId: null,
        },
        sparkResult,
      },
    });
    const quiet = show(ran('level'), /^Linked feature-identity\.$/);
    expect(quiet.className).toContain('spark-step-line');
    expect(quiet.textContent).toBe('Linked feature-identity.');
    expect(quiet.getAttribute('title')).toBe('No card: the agent’s mode allows it.');
    cleanup();
    const running = show(ran('level', { state: 'running', message: null, url: null }), /^Linking/);
    expect(running.textContent).not.toContain('?');
    cleanup();
    const failed = show(
      ran('level', { state: 'failed', message: 'No such folder.', url: null }),
      /^Link feature-identity to this chat\?/,
    );
    expect(failed.textContent).toContain('It failed.');
    cleanup();
    const asked = show(ran('user'), /^Link feature-identity to this chat\?/);
    expect(asked.textContent).toContain('Linked feature-identity.');
    cleanup();
    const unknown = ran('level');
    delete unknown.payload.sparkResult;
    expect(show(unknown, /^Link feature-identity to this chat\?/)).toBeTruthy();
  });

  it('shows a threads split while it starts, and leaves it to the split once started', () => {
    const split = (state: 'running' | 'done'): Approval => ({
      ...approval,
      kind: 'spark_action',
      title: 'Start these threads?',
      status: 'allowed',
      decisionOptionId: 'confirm',
      decidedBy: 'level',
      decidedAt: '2026-11-20T10:00:01.000Z',
      payload: {
        ...approval.payload,
        command: null,
        sparkAction: {
          action: 'start_threads',
          parent: { id: '7a1f0c1e-6f0e-4d57-9a3e-0d8a53a7b301', title: 'Lead' },
          pieces: [],
        },
        sparkResult: { state, message: state === 'done' ? 'Started 1 thread.' : null, url: null },
      },
    });
    expect(show(split('running'), /^Starting the threads…$/).className).toContain(
      'spark-step-line',
    );
    cleanup();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ApprovalCard approval={split('done')} provider="claude" agent="Bolt" repo={null} />
      </QueryClientProvider>,
    );
    expect(screen.queryByRole('group')).toBeNull();
  });

  it('asks the question in its title and shows a short command once', () => {
    const card = show(approval);
    expect(within(card).getByText('pnpm test', { selector: 'code' })).toBeTruthy();
    expect(card.querySelector('pre')).toBeNull();
    expect(card.textContent).not.toContain('wants to run');
    expect(buttonNames(card)).toEqual(['Yes', 'Always allow in this camp', 'No', 'Details']);
    expect(within(card).queryByRole('status')).toBeNull();
  });

  it('is a quiet row that says it waits for an answer, with small buttons', () => {
    const card = show(approval);
    expect(card.classList.contains('calm')).toBe(true);
    expect(card.classList.contains('caution')).toBe(false);
    const described = document.getElementById(card.getAttribute('aria-describedby') ?? '');
    expect(described?.textContent).toBe('Waiting for your answer.');
    const yes = within(card).getByRole('button', { name: /^Yes/ });
    expect(yes.className).toBe('btn soft xs');
    expect(yes.getAttribute('aria-keyshortcuts')).toBe('Enter');
    expect(within(card).getByRole('button', { name: /^No/ }).className).toContain('xs');
  });

  it('shows the whole command under the title when the title shortens it', () => {
    const command = 'cd web && pnpm test -- --run src/chat/approvals/ApprovalCard.test.tsx';
    const card = show(
      { ...approval, title: command, payload: { ...approval.payload, command } },
      /^Run pnpm test/,
    );
    expect(within(card).getByText(command, { selector: 'pre' })).toBeTruthy();
  });

  it('marks a card outside the camp with a warning icon beside its reason', () => {
    const command = 'chmod +x ~/scripts/a.sh';
    const card = show(
      {
        ...approval,
        title: command,
        payload: { ...approval.payload, command, outsideWrite: '~/scripts/a.sh' },
        reason: 'This changes ~/scripts/a.sh, which is outside the camp folders',
        options: [
          { optionId: 'once', name: 'Allow once', kind: 'allow_once' },
          { optionId: 'no', name: 'Deny', kind: 'reject_once' },
        ],
      },
      /^Run chmod \+x ~\/scripts\/a\.sh\?$/,
    );
    expect(card.classList.contains('caution')).toBe(true);
    const reason = card.querySelector('.appr-caution');
    expect(reason?.querySelector('svg')).toBeTruthy();
    expect(reason?.textContent).toBe(
      'This changes ~/scripts/a.sh, which is outside the camp folders, whatever your permissions.',
    );
    expect(buttonNames(card)).toEqual(['Allow once', 'Allow for this session', 'Deny', 'Details']);
  });

  it('does not say "whatever your permissions" on a write Spark could not place', () => {
    const command = 'cp a "$HOME/.zshrc.$(date +%s)"';
    const card = show(
      {
        ...approval,
        title: command,
        payload: { ...approval.payload, command },
        reason: 'Spark could not tell where this command writes, so it asks',
      },
      /^Run cp a/,
    );
    expect(card.querySelector('.appr-caution')?.textContent).toBe(
      'Spark could not tell where this command writes, so it asks.',
    );
  });

  it('answers from the keyboard: Enter allows and Escape denies', async () => {
    const decided: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        decided.push(`${String(url)} ${String(init?.body)}`);
        return new Response('{}', { status: 500 });
      }),
    );
    const card = show(approval);
    const heading = card.querySelector<HTMLElement>('.appr-h')!;
    expect(heading.tabIndex).toBe(0);
    heading.focus();
    fireEvent.keyDown(heading, { key: 'Escape' });
    await waitFor(() => expect(decided.join()).toContain('"optionId":"no"'));
    vi.unstubAllGlobals();
  });

  it('keeps the folder and the allowlist note folded under Details', () => {
    const card = show(approval);
    const details = within(card).getByRole('button', { name: 'Details' });
    expect(details.getAttribute('aria-expanded')).toBe('false');
    expect(card.textContent).not.toContain('Runs in');
    fireEvent.click(details);
    expect(details.getAttribute('aria-expanded')).toBe('true');
    expect(card.textContent).toContain("Runs in /work. It isn't on the camp's allowlist yet.");
  });

  it('puts the agent’s own reason under Details', () => {
    const card = show({
      ...approval,
      payload: { ...approval.payload, agentReason: 'to check the build' },
    });
    expect(card.textContent).not.toContain('asks because');
    fireEvent.click(within(card).getByRole('button', { name: 'Details' }));
    expect(card.textContent).toContain('Bolt asks because: to check the build');
  });

  it('names the sub-agent that asked', () => {
    const card = show({ ...approval, payload: { ...approval.payload, subagent: 'Explore' } });
    expect(card.textContent).toContain("Asked by Bolt's sub-agent Explore.");
  });

  it('offers no plain allow for a cloud delete', () => {
    const card = show({
      ...approval,
      payload: { ...approval.payload, destroy: ['context qa · namespace lab · pod fake'] },
      reason: 'Spark cannot undo this deletion',
    });
    expect(buttonNames(card)).toEqual(['Hold to delete', 'No', 'Details']);
    expect(card.textContent).toContain('context qa · namespace lab · pod fake');
  });

  it('asks to hold before a force push and offers no plain or project allow', () => {
    const push = 'git push --force-with-lease origin feature';
    const card = show(
      {
        ...approval,
        title: push,
        payload: { ...approval.payload, command: push, forcePush: ['feature'] },
        reason: 'This rewrites history on feature on the remote',
      },
      /^Force push\?$/,
    );
    expect(buttonNames(card)).toEqual(['Hold to force push', 'No', 'Details']);
    expect(card.textContent).toContain(
      'This rewrites history on feature on the remote, whatever your permissions.',
    );
    expect(card.textContent).toContain('wants to rewrite history on the remote.');
  });

  it('asks to hold before a send that holds a secret value, naming only the file', () => {
    const push = 'git push origin spark/fix';
    const card = show(
      {
        ...approval,
        title: push,
        payload: { ...approval.payload, command: push, secretSend: ['.env'] },
        reason: 'This sends a value from .env off this computer',
      },
      /^Send a secret value\?$/,
    );
    expect(card.textContent).toContain('wants to send something that holds a value from .env.');
    expect(card.textContent).toContain(
      'This sends a value from .env off this computer, whatever your permissions.',
    );
    expect(buttonNames(card)).toEqual(['Hold to allow once', 'No', 'Details']);
  });

  it('titles an edit by its file and shows the change count beside the title', () => {
    const card = show(
      {
        ...approval,
        kind: 'edit',
        title: 'Edit notes.txt',
        payload: {
          ...approval.payload,
          command: null,
          paths: ['src/notes.txt'],
          diffs: [{ path: 'src/notes.txt', oldText: 'a\nb\n', newText: 'a\nc\nd\n' }],
        },
      },
      /^Edit notes\.txt\?$/,
    );
    expect(card.querySelector('.appr-h .appr-count')?.textContent).toBe('+2 −1');
    expect(card.querySelector('figure .appr-count')).toBeNull();
    expect(within(card).getByRole('region', { name: 'Changes to src/notes.txt' })).toBeTruthy();
  });

  it("shows a web fetch's full address while it waits, not the work log's past tense", () => {
    const address = 'https://docs.example.com/guide?page=2';
    const card = show(
      {
        ...approval,
        kind: 'other',
        title: `Fetch ${address}`,
        payload: { ...approval.payload, command: null, cwd: null },
      },
      /^Allow this action\?$/,
    );
    expect(card.textContent).toContain(`Fetch ${address}`);
    expect(card.textContent).not.toContain('Fetched');
  });

  it('folds an answered approval into one resolved line with the command and the choice', () => {
    const card = show({
      ...approval,
      status: 'denied',
      decidedBy: 'user',
      decisionOptionId: 'no',
      scope: 'once',
      decidedAt: '2026-09-26T10:00:05.000Z',
    });
    expect(within(card).queryAllByRole('button')).toEqual([]);
    expect(within(card).getByText('pnpm test').tagName).toBe('CODE');
    expect(within(card).queryByText(/Runs in/)).toBeNull();
    expect(within(card).getByRole('status').textContent).toBe("Chose: No.The command didn't run.");
  });
});
