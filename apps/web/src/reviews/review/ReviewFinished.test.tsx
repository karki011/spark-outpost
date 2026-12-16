// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GithubReview } from '@spark-outpost/contracts';
import { inboxItem } from '../inbox-item-fixture.ts';
import { inboxRow } from '../pull-rows.ts';
import { ReviewFinished, ReviewHistory } from './ReviewFinished.tsx';
import { review, reviewStep } from './review-fixture.ts';

const openWorkflowRun = vi.hoisted(() => vi.fn());
vi.mock('../../crew-flows/run-route.ts', () => ({ openWorkflowRun }));

afterEach(() => {
  cleanup();
  openWorkflowRun.mockClear();
});

const NOW = Date.parse('2026-11-15T16:00:00Z');
const row = inboxRow(
  inboxItem({
    id: 'acme/api#1',
    number: 1,
    title: 'Rotate refresh tokens',
    headSha: review().headSha,
  }),
);

const BODY = [
  '[High] src/auth/session.ts:88 The refresh token is written to the log.',
  '[Medium] src/auth/rotate.ts:41 No test covers a rotation that fails halfway.',
  '[High] src/auth/store.ts:12 The old token stays valid after rotation.',
  '[Low] README.md:3 The rotation section still names the old flag.',
].join('\n');

const marked = review({
  body: BODY,
  steps: [
    reviewStep(),
    reviewStep({
      stepId: 'security',
      label: 'Security pass',
      outcome: 'partial',
      notChecked: ['The migration was not run against real data.'],
    }),
  ],
  posted: [
    {
      kind: 'comment',
      url: 'https://github.com/acme/api/pull/1#pullrequestreview-9',
      at: '2026-11-15T14:06:00Z',
      inlineComments: 3,
    },
  ],
});

function show(shown: GithubReview) {
  render(
    <ReviewFinished
      row={row}
      review={shown}
      now={NOW}
      actions={<button type="button">Review again</button>}
      onOpenChat={() => undefined}
    />,
  );
}

function showOn(headSha: string, shown: GithubReview) {
  render(
    <ReviewFinished
      row={{ ...row, headSha }}
      review={shown}
      now={NOW}
      actions={null}
      onOpenChat={() => undefined}
    />,
  );
}

const sections = () =>
  screen
    .getAllByRole('region')
    .map((section) => section.getAttribute('aria-label'))
    .filter((label) => label?.endsWith('findings'));

describe('a review of a commit the pull request has moved on from', () => {
  const EARLIER = 'Reviewed an earlier commit';

  it('says so beside the verdict, with an icon', () => {
    showOn('b'.repeat(40), marked);
    const card = screen.getByRole('region', { name: 'Review result' });
    const notice = within(card).getByText(EARLIER);
    expect(notice.querySelector('svg')).toBeTruthy();
    expect(notice.parentElement).toBe(
      within(card).getByText('Needs changes before merging').parentElement,
    );
  });

  it('says nothing when the reviewed commit is the pull request’s head', () => {
    showOn(marked.headSha.toUpperCase(), marked);
    expect(screen.queryByText(EARLIER)).toBeNull();
  });
});

describe('the finished review', () => {
  it('opens with a verdict, the reviewer, the commit and a count per severity', () => {
    show(marked);
    const card = screen.getByRole('region', { name: 'Review result' });
    expect(within(card).getByText('Needs changes before merging')).toBeTruthy();
    expect(within(card).getByText('a41c9e2')).toBeTruthy();
    expect(within(card).getByText('2 high')).toBeTruthy();
    expect(within(card).getByText('1 medium')).toBeTruthy();
    expect(within(card).queryByText('0 critical')).toBeNull();
    expect(within(card).getByRole('button', { name: 'Review again' })).toBeTruthy();
  });

  it('groups the findings by severity, worst first, each with its place', () => {
    show(marked);
    expect(sections()).toEqual(['High findings', 'Medium findings', 'Low findings']);
    const high = screen.getByRole('region', { name: 'High findings' });
    const rows = within(high).getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(rows[0]?.textContent).toContain('src/auth/session.ts:88');
    expect(rows[0]?.textContent).toContain('The refresh token is written to the log.');
    expect(rows[1]?.textContent).toContain('src/auth/store.ts:12');
    const low = screen.getByRole('region', { name: 'Low findings' });
    expect(within(low).getByText('README.md:3')).toBeTruthy();
  });

  it('offers Send to chat on each finding and on the whole review', () => {
    show(marked);
    const high = screen.getByRole('region', { name: 'High findings' });
    expect(within(high).getAllByRole('button', { name: /Send to chat/ })).toHaveLength(2);
    const card = screen.getByRole('region', { name: 'Review result' });
    expect(within(card).getByRole('button', { name: /Send to chat/ })).toBeTruthy();
  });

  it('lists what was not checked and what was posted to GitHub', () => {
    show(marked);
    const missed = screen.getByRole('region', { name: 'Not checked' });
    expect(within(missed).getByText('The migration was not run against real data.')).toBeTruthy();
    const posted = screen.getByRole('region', { name: 'Posted to GitHub' });
    expect(within(posted).getByText('A comment with 3 inline notes')).toBeTruthy();
    expect(within(posted).getByText(/no approval given/)).toBeTruthy();
    expect(within(posted).getByRole('link', { name: 'View' }).getAttribute('href')).toBe(
      'https://github.com/acme/api/pull/1#pullrequestreview-9',
    );
  });

  it('leaves both sections out when there is nothing to list', () => {
    show(review({ body: 'No findings.' }));
    expect(screen.queryByRole('region', { name: 'Not checked' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Posted to GitHub' })).toBeNull();
    expect(screen.getByText('No findings')).toBeTruthy();
  });

  it('shows a reply with no severity marks whole under Review', () => {
    show(review({ body: 'The change reads well.\n\nOne thought: rename `rotate`.' }));
    const whole = screen.getByRole('region', { name: 'Review' });
    expect(whole.textContent).toContain('The change reads well.');
    expect(whole.textContent).toContain('One thought: rename rotate.');
    expect(sections()).toEqual([]);
    expect(screen.queryByText('0 critical')).toBeNull();
  });

  it('says why a failed review failed', () => {
    show(review({ state: 'failed', body: null, error: 'The agent could not start.' }));
    expect(screen.getByText('The review failed')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toBe('The agent could not start.');
    expect(screen.queryByRole('button', { name: /Send to chat/ })).toBeNull();
  });

  it('identifies automatic workflows without inventing a GitHub post', () => {
    show(
      review({
        startedFrom: 'github_auto',
        reviewer: { kind: 'workflow', id: 'workflow1', name: 'PR review' },
        body: 'No findings.',
      }),
    );
    expect(screen.getByText(/PR review · Automatic review · Workflow/)).toBeTruthy();
    expect(screen.getByText('No GitHub post recorded')).toBeTruthy();
    expect(screen.queryByText('0 high')).toBeNull();
  });

  it('opens the run behind the review', () => {
    show(marked);
    fireEvent.click(screen.getByRole('button', { name: 'Open run' }));
    expect(openWorkflowRun).toHaveBeenCalledWith(marked.workflowRunId);
  });
});

describe('the history strip', () => {
  const earlier = review({
    id: '44444444-4444-4444-8444-444444444444',
    headSha: '9d02b7f000000000000000000000000000000000',
    body: 'No findings.',
    finishedAt: '2026-11-14T10:00:00Z',
  });

  it('has one entry per reviewed commit and marks the one shown', () => {
    const onSelect = vi.fn();
    render(
      <ReviewHistory
        reviews={[marked, earlier]}
        selectedId={marked.id}
        now={NOW}
        onSelect={onSelect}
      />,
    );
    const strip = screen.getByRole('region', { name: 'Reviews of this pull request' });
    const entries = within(strip).getAllByRole('button');
    expect(entries).toHaveLength(2);
    expect(entries[0]?.getAttribute('aria-pressed')).toBe('true');
    expect(entries[0]?.textContent).toContain('a41c9e2');
    expect(entries[0]?.textContent).toContain('Needs changes');
    expect(entries[1]?.getAttribute('aria-pressed')).toBe('false');
    expect(entries[1]?.textContent).toContain('9d02b7f');
    expect(entries[1]?.textContent).toContain('No findings');
    fireEvent.click(entries[1] as HTMLElement);
    expect(onSelect).toHaveBeenCalledWith(earlier.id);
  });
});
