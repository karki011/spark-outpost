import { describe, expect, it } from 'vitest';
import { NONE_STATED, REPORTED_BLOCKER, reportStatus } from '@spark-outpost/contracts';
import { buildReport, reportText, REPORT_SHAPE, type ReportFacts } from './report.ts';

const NOTHING_TO_REVIEW: ReportFacts = {
  status: 'done',
  branch: 'spark/orders-api',
  committed: false,
  pushed: false,
  pullRequest: null,
};

const ok = (reply: string) =>
  buildReport({ status: 'succeeded', reply, error: null }, NOTHING_TO_REVIEW);

describe('a thread report’s result', () => {
  it('asks the agent for done, partial or blocked', () => {
    expect(REPORT_SHAPE).toContain('"Result:"');
    expect(REPORT_SHAPE).toContain('a check or review that found problems is done');
  });

  it('reads Result: blocked as Needs you, with the blocker named in the text', () => {
    const report = ok(
      ['Result: blocked', 'Changed: None', 'Risks: None', 'Blockers: The API key is missing.'].join(
        '\n',
      ),
    );
    expect(report).toMatchObject({ result: 'blocked', status: 'needs_you', reason: null });
    expect(reportText(report).split('\n')[0]).toBe(`Status: Needs you (${REPORTED_BLOCKER})`);
  });

  it('keeps the status for done or partial, even with blockers listed', () => {
    const report = ok(
      ['Result: **done**', 'Changed: None', 'Blockers: Tests found two bugs.'].join('\n'),
    );
    expect(report).toMatchObject({ result: 'done', status: 'done' });
    expect(ok('Result: partial\nChanged: Half of it.\nBlockers: None').status).toBe('done');
  });

  it('reads a reply with no Result that changed nothing and names a blocker as blocked', () => {
    const report = ok('Changed: None\nRisks: None\nBlockers: I need the staging URL.');
    expect(report).toMatchObject({ result: null, status: 'needs_you' });
    expect(ok('Changed: Added the route.\nBlockers: I need the staging URL.').status).toBe('done');
    expect(ok('Changed: None\nBlockers: None').status).toBe('done');
  });

  it('keeps the opening lines as Changed when the reply has only a Result line', () => {
    expect(ok('I added the route.\n\nResult: done').changed).toBe('I added the route.');
  });

  it('keeps what the Result line says beyond the word in Also said', () => {
    const report = ok('Result: done, but staging is flaky\nChanged: Added the route.');
    expect(report.result).toBe('done');
    expect(report.said).toContain('but staging is flaky');
    const other = ok('Result: tests pass 12/12\nChanged: Added the route.');
    expect(other.result).toBeNull();
    expect(other.said).toContain('tests pass 12/12');
  });

  it('reads common ways of saying nothing changed or nothing blocks', () => {
    expect(ok('Changed: No changes.\nBlockers: I need the staging URL.').status).toBe('needs_you');
    expect(ok('Changed: Nothing changed\nBlockers: No blockers.').status).toBe('done');
    expect(ok('Changed: None\nBlockers: N/A').status).toBe('done');
  });

  it('keeps a Result line’s extra words out of Changed when only Result is labelled', () => {
    const report = ok('I added the route.\n\nResult: done, but staging is flaky');
    expect(report.changed).toBe('I added the route.');
    expect(report.said).toBe('but staging is flaky');
    expect(ok('Result: done, but staging is flaky').changed).toBe(NONE_STATED);
  });

  it('reads list markers and emphasis around None as nothing', () => {
    expect(ok('Changed: None\nBlockers:\n- None').status).toBe('done');
    expect(ok('Changed: None\nBlockers: 1) None').status).toBe('done');
    expect(ok('Changed:\n- **None**\nBlockers: I need the staging URL.').status).toBe('needs_you');
  });

  it('names an older stored report with a blocker Needs you when it is sent on', () => {
    const stored = { ...ok('Changed: None\nBlockers: None'), blockers: 'I need the key.' };
    expect(stored.status).toBe('done');
    expect(reportText(stored).split('\n')[0]).toBe(`Status: Needs you (${REPORTED_BLOCKER})`);
    expect(reportStatus(stored)).toBe('needs_you');
    expect(reportStatus({ ...stored, reason: 'Its turn was stopped.' })).toBe('done');
  });
});
