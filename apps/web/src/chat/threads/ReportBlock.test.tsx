// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  NONE_STATED,
  REPORT_FOOTER,
  REPORT_FOR,
  type ThreadReport,
} from '@spark-outpost/contracts';
import { OpenThreadContext } from '../split/open-thread.ts';
import { ReportBlock } from './ReportBlock.tsx';

afterEach(cleanup);

const CAMP = '11111111-1111-4111-8111-111111111111';
const THREAD = '22222222-2222-4222-8222-222222222222';

const REPORT: ThreadReport = {
  status: 'ready_for_review',
  reason: null,
  result: null,
  changed: 'New payments/v2 client, 14 files.',
  risks: 'Refund path is untested.',
  blockers: '',
  said: '',
  suggested: [],
  branch: 'spark/payments-api-v2',
  committed: true,
  pushed: true,
  pullRequest: {
    number: 412,
    url: 'https://github.com/acme/shop/pull/412',
    state: 'open',
    checks: 'passing',
  },
};

const from = { id: THREAD, title: 'Payments API v2' };

describe('a thread’s report', () => {
  it('shows the fixed fields, Spark’s own branch record and who wrote it', () => {
    render(<ReportBlock from={from} report={REPORT} />);
    fireEvent.click(screen.getByRole('button', { name: 'Report' }));
    const block = screen.getByRole('region', { name: 'Report from Payments API v2' });
    const terms = [...block.querySelectorAll('dt')].map((term) => term.textContent);
    expect(terms).toEqual(['Changed', 'Branch and pull request', 'Risks', 'Blockers']);
    expect(block.textContent).toContain('New payments/v2 client, 14 files.');
    expect(block.textContent).toContain(
      'spark/payments-api-v2 · committed · pushed · #412 · checks passing',
    );
    expect(within(block).getByRole('link', { name: 'Pull request 412' }).getAttribute('href')).toBe(
      REPORT.pullRequest!.url,
    );
    expect(block.textContent).toContain('Ready for review');
    expect(block.textContent).toContain(REPORT_FOOTER);
    expect(block.textContent).toContain(REPORT_FOR);
  });

  it('shows the check verdict, its findings and a checked footer', () => {
    const check = {
      verdict: 'open' as const,
      reviewer: { provider: 'codex', model: 'gpt', label: 'GPT-5.2' },
      found: 1,
      open: [{ severity: 'high' as const, path: 'api.ts', line: 4, text: 'Drops retries.' }],
      others: [{ severity: 'low' as const, path: null, line: null, text: 'Rename x.' }],
      reason: null,
    };
    render(<ReportBlock from={from} report={{ ...REPORT, check }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Report' }));
    const block = screen.getByRole('region', { name: 'Report from Payments API v2' });
    const terms = [...block.querySelectorAll('dt')].map((term) => term.textContent);
    expect(terms).toContain('Check');
    expect(block.textContent).toContain('Checked by GPT-5.2 · 1 problem still open');
    expect(block.textContent).toContain('[High] api.ts:4 Drops retries.');
    expect(block.textContent).toContain('[Low] Rename x.');
    expect(block.textContent).toContain('checked by GPT-5.2');
    expect(block.textContent).not.toContain(REPORT_FOOTER);
  });

  it('starts folded to its header and unfolds from the Report button', () => {
    render(<ReportBlock from={from} report={REPORT} />);
    const toggle = screen.getByRole('button', { name: 'Report' });
    const body = document.getElementById(toggle.getAttribute('aria-controls')!)!;
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(body.hidden).toBe(true);
    expect(screen.getByText('Ready for review')).toBeTruthy();
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(body.hidden).toBe(false);
    fireEvent.click(toggle);
    expect(body.hidden).toBe(true);
  });

  it('starts unfolded when the thread needs you', () => {
    render(<ReportBlock from={from} report={{ ...REPORT, status: 'needs_you' }} />);
    expect(screen.getByRole('button', { name: 'Report' }).getAttribute('aria-expanded')).toBe(
      'true',
    );
  });

  it('shows the thread’s current status once it has moved on, and folds', () => {
    render(
      <ReportBlock from={from} report={{ ...REPORT, status: 'needs_you' }} currentStatus="done" />,
    );
    const header = screen.getByRole('region', { name: 'Report from Payments API v2' });
    expect(within(header).getByText('Done')).toBeTruthy();
    expect(within(header).queryByText('Needs you')).toBeNull();
    expect(screen.getByRole('button', { name: 'Report' }).getAttribute('aria-expanded')).toBe(
      'false',
    );
  });

  it('keeps its fold when the thread’s status changes while it is shown', () => {
    const view = render(<ReportBlock from={from} report={REPORT} currentStatus="needs_you" />);
    const toggle = screen.getByRole('button', { name: 'Report' });
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    view.rerender(<ReportBlock from={from} report={REPORT} currentStatus="done" />);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getAllByText('Done').length).toBeGreaterThan(0);
  });

  it('waits for the thread’s status before choosing to unfold', () => {
    const view = render(
      <ReportBlock
        from={from}
        report={{ ...REPORT, status: 'needs_you' }}
        currentStatus="loading"
      />,
    );
    const toggle = screen.getByRole('button', { name: 'Report' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    view.rerender(
      <ReportBlock from={from} report={{ ...REPORT, status: 'needs_you' }} currentStatus="done" />,
    );
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
  });

  it('reads an older report that changed nothing and names a blocker as Needs you', () => {
    const older = {
      ...REPORT,
      status: 'done' as const,
      changed: 'None',
      blockers: 'I need the key.',
    };
    render(<ReportBlock from={from} report={older} />);
    expect(screen.getByText('Needs you')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Report' }).getAttribute('aria-expanded')).toBe(
      'true',
    );
  });

  it('shows what else the agent said under the three sections', () => {
    const said = 'node --test passes: 1 test.\n\nVerification: ran it twice.';
    render(<ReportBlock from={from} report={{ ...REPORT, said }} />);
    const block = screen.getByRole('region', { name: 'Report from Payments API v2' });
    const terms = [...block.querySelectorAll('dt')].map((term) => term.textContent);
    expect(terms).toEqual(['Changed', 'Branch and pull request', 'Risks', 'Blockers', 'Also said']);
    expect(block.textContent).toContain('node --test passes: 1 test.');
    expect(block.textContent).toContain('Verification: ran it twice.');
  });

  it('reads “None stated” for a section the agent left out', () => {
    render(<ReportBlock from={from} report={{ ...REPORT, risks: '  ', blockers: '' }} />);
    const values = [...document.querySelectorAll('dd')].map((value) => value.textContent);
    expect(values.filter((value) => value === NONE_STATED)).toHaveLength(2);
  });

  it('says what happened when the turn failed, and what Spark has not recorded', () => {
    const failed: ThreadReport = {
      ...REPORT,
      status: 'needs_you',
      reason: 'Its turn was stopped.',
      branch: null,
      committed: false,
      pushed: false,
      pullRequest: null,
    };
    render(<ReportBlock from={from} report={failed} />);
    const block = screen.getByRole('region', { name: 'Report from Payments API v2' });
    expect(block.querySelector('dt')?.textContent).toBe('What happened');
    expect(block.textContent).toContain('Its turn was stopped.');
    expect(block.textContent).toContain('Needs you');
    expect(block.textContent).toContain(
      'No branch · not committed · not pushed · no pull request yet',
    );
  });

  it('keeps the verdict, the pull request and whose report it is in view while folded', () => {
    const check = {
      verdict: 'passed' as const,
      reviewer: { provider: 'codex', model: 'gpt', label: 'GPT-5.2' },
      found: 0,
      open: [],
      others: [],
      reason: null,
    };
    render(<ReportBlock from={from} report={{ ...REPORT, check }} />);
    const header = screen.getByRole('region').querySelector('header')!;
    expect(header.textContent).toContain('Payments API v2');
    expect(header.textContent).toContain('Ready for review');
    expect(header.textContent).toContain('Checked by GPT-5.2 · no blocking problems');
    expect(header.textContent).toContain(REPORT_FOR);
    expect(within(header).getByRole('link', { name: 'PR #412' }).getAttribute('href')).toBe(
      REPORT.pullRequest!.url,
    );
  });

  it('opens beside the camp conversation when the panes allow it', () => {
    const onOpenChat = vi.fn();
    const openThread = vi.fn();
    render(
      <OpenThreadContext value={openThread}>
        <ReportBlock from={from} report={REPORT} campChatId={CAMP} onOpenChat={onOpenChat} />
      </OpenThreadContext>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'View thread: Payments API v2' }));
    expect(openThread).toHaveBeenCalledExactlyOnceWith(THREAD, CAMP);
    expect(onOpenChat).not.toHaveBeenCalled();
  });

  it('opens the thread from View thread, which goes once that chat is gone', () => {
    const onOpenChat = vi.fn();
    const { rerender } = render(
      <ReportBlock from={from} report={REPORT} onOpenChat={onOpenChat} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'View thread: Payments API v2' }));
    expect(onOpenChat).toHaveBeenCalledWith(THREAD);
    rerender(
      <ReportBlock
        from={{ id: null, title: 'Payments API v2' }}
        report={REPORT}
        onOpenChat={onOpenChat}
      />,
    );
    expect(screen.queryByRole('button', { name: /^View thread/ })).toBeNull();
    expect(screen.getByRole('heading').textContent).toContain('Payments API v2');
  });
});
