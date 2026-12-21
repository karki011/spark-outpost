import { describe, expect, it } from 'vitest';
import { NONE_STATED } from '@spark-outpost/contracts';
import { buildReport, REPORT_SHAPE, replyStatesResult, type ReportFacts } from './report.ts';
import { nudgeDue, RESULT_NUDGE, RESULT_NUDGES_MAX, type NudgeFacts } from './result-nudge.ts';
import { statedResultSchema, type StatedResult } from './stated-result.ts';

const FACTS: ReportFacts = {
  status: 'done',
  branch: 'spark/orders-api',
  committed: true,
  pushed: false,
  pullRequest: null,
};

const built = (reply: string, stated: StatedResult | null, status: 'succeeded' | 'failed') =>
  buildReport({ status, reply, error: null }, FACTS, stated);

describe('a result the thread stated with spark_thread_result', () => {
  it('is preferred over the Result line and sections of the reply', () => {
    const report = built(
      'Result: partial\nChanged: Half.\nRisks: Flaky.',
      { outcome: 'done', summary: 'Added the route.', changed: 'The route and its test.' },
      'succeeded',
    );
    expect(report).toMatchObject({
      result: 'done',
      changed: 'The route and its test.',
      risks: 'Flaky.',
      blockers: NONE_STATED,
    });
    expect(report.said).toContain('Summary: Added the route.');
  });

  it('uses the summary as Changed when it names no changes', () => {
    const report = built(
      'Working on it.',
      { outcome: 'done', summary: 'Added the route.' },
      'succeeded',
    );
    expect(report.changed).toBe('Added the route.');
    expect(report.said).toBe('Working on it.');
  });

  it('keeps suggested threads from the tool call, or from the reply when the call has none', () => {
    const stated: StatedResult = { outcome: 'done', summary: 'Added the route.' };
    const reply = 'Done.\n\nSuggested threads:\n- Rate limits: Add limits to the route.';
    const titles = (report: ReturnType<typeof built>) => report.suggested.map((item) => item.title);
    expect(titles(built(reply, stated, 'succeeded'))).toEqual(['Rate limits']);
    const inCall = { ...stated, suggested: '- Docs: Document the route.' };
    expect(titles(built(reply, inCall, 'succeeded'))).toEqual(['Docs']);
  });

  it('reads blocked as Needs you and request_review as Ready for review', () => {
    expect(
      built('', { outcome: 'blocked', summary: 'No key.', blockers: 'The API key.' }, 'succeeded')
        .status,
    ).toBe('needs_you');
    expect(built('', { outcome: 'request_review', summary: 'Reviewed.' }, 'succeeded').status).toBe(
      'ready_for_review',
    );
  });

  it('never hides a failed turn', () => {
    const report = built('', { outcome: 'request_review', summary: 'Reviewed.' }, 'failed');
    expect(report.status).toBe('needs_you');
    expect(report.reason).not.toBeNull();
  });

  it('accepts only the four outcomes and a one-line summary within limits', () => {
    expect(statedResultSchema.safeParse({ outcome: 'merged', summary: 'x' }).success).toBe(false);
    expect(statedResultSchema.safeParse({ outcome: 'done', summary: '' }).success).toBe(false);
    expect(
      statedResultSchema.safeParse({ outcome: 'done', summary: 'x'.repeat(301) }).success,
    ).toBe(false);
    expect(statedResultSchema.safeParse({ outcome: 'partial', summary: 'Half.' }).success).toBe(
      true,
    );
  });

  it('is asked for in the task wrapper, with the Result line as the fallback', () => {
    expect(REPORT_SHAPE).toContain('spark_thread_result');
    expect(REPORT_SHAPE).toContain('request_review');
    expect(REPORT_SHAPE).toContain('"Result:"');
  });
});

describe('asking a thread again for its report', () => {
  const due = (facts: Partial<NudgeFacts>) =>
    nudgeDue({
      kind: 'task',
      runStatus: 'succeeded',
      reply: 'I added the route.',
      progress: { stated: null, nudges: 0 },
      ...facts,
    });

  it('asks when a task turn succeeded with no Result line and no stated result', () => {
    expect(due({})).toBe(true);
    expect(due({ progress: { stated: null, nudges: RESULT_NUDGES_MAX - 1 } })).toBe(true);
  });

  it('asks at most twice', () => {
    expect(RESULT_NUDGES_MAX).toBe(2);
    expect(due({ progress: { stated: null, nudges: 2 } })).toBe(false);
  });

  it('does not ask when the reply has a Result line or the result was stated', () => {
    expect(due({ reply: 'Changed: the route.\n\nResult: done' })).toBe(false);
    expect(due({ progress: { stated: { outcome: 'done', summary: 'Done.' }, nudges: 0 } })).toBe(
      false,
    );
  });

  it('never asks after a stopped or failed turn, or for anything but a task', () => {
    expect(due({ runStatus: 'cancelled' })).toBe(false);
    expect(due({ runStatus: 'failed' })).toBe(false);
    expect(due({ runStatus: 'gone' })).toBe(false);
    expect(due({ kind: 'message' })).toBe(false);
  });

  it('says it is from Spark and asks for the report shape', () => {
    expect(RESULT_NUDGE).toContain('not by the user');
    expect(RESULT_NUDGE).toContain(REPORT_SHAPE);
    expect(replyStatesResult('Result: blocked')).toBe(true);
    expect(replyStatesResult('All done.')).toBe(false);
  });
});
