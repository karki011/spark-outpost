import { CHAT_MESSAGE_MAX } from '@spark-outpost/contracts';
import { describe, expect, it } from 'vitest';
import { mergeOrder, wrapUpBody, type WrapUpPiece } from './wrap-up.ts';

const RECORD = { branch: 'spark/orders-api', committed: true, pushed: true, pullRequest: null };

function piece(id: string, overrides: Partial<WrapUpPiece> = {}): WrapUpPiece {
  return {
    id,
    title: id,
    position: 0,
    status: 'ready_for_review',
    reason: null,
    record: RECORD,
    stackedOn: null,
    ...overrides,
  };
}

const PLAN = [
  piece('Orders API', {
    record: {
      ...RECORD,
      pullRequest: {
        number: 41,
        url: 'https://github.com/acme/shop/pull/41',
        state: 'open',
        checks: 'passing',
      },
    },
  }),
  piece('Orders page', {
    position: 1,
    status: 'needs_you',
    reason: 'Its turn\nfailed.',
    record: { branch: 'spark/orders-page', committed: false, pushed: false, pullRequest: null },
    stackedOn: 'Orders API',
  }),
  piece('Docs', {
    position: 2,
    status: 'held',
    reason: 'Held: “Orders page” did not finish. Start anyway starts it.',
    record: null,
  }),
];

describe('the wrap-up Spark writes for a parent', () => {
  it('says Spark wrote it, not the user, and asks for a report and no new work', () => {
    const lines = wrapUpBody(PLAN).split('\n');
    expect(lines[0]).toContain('Spark wrote this message; the user did not write it.');
    expect(lines.at(-1)).toContain('This is a report and asks for no new work.');
  });

  it('gives each thread its status with Spark’s own record, by title', () => {
    const text = wrapUpBody(PLAN);
    expect(text).toContain(
      '“Orders API”: Ready for review · branch spark/orders-api · committed · pushed · pull request #41 (open, checks passing) https://github.com/acme/shop/pull/41',
    );
    expect(text).toContain(
      '“Orders page”: Needs you (Its turn failed.) · branch spark/orders-page · not committed · not pushed · no pull request · stacked on “Orders API”',
    );
    expect(text).toContain(
      '“Docs”: Held (Held: “Orders page” did not finish. Start anyway starts it.)',
    );
    expect(text).toContain("Spark's own record as it is now");
    expect(text).not.toContain('@');
  });

  it('adds each thread’s check verdict and its open problems', () => {
    const check = {
      verdict: 'open' as const,
      reviewer: { provider: 'codex', model: 'gpt', label: 'GPT-5.2' },
      found: 1,
      open: [{ severity: 'high' as const, path: 'api.ts', line: 4, text: 'Drops retries.' }],
      others: [],
      reason: null,
    };
    const text = wrapUpBody([piece('Orders API', { check })]);
    expect(text).toContain(
      'check: Checked by GPT-5.2 · 1 problem still open · open: [High] api.ts:4 Drops retries.',
    );
  });

  it('keeps a thread’s check within its share, with the reason when the second look did not finish', () => {
    const finding = { severity: 'high' as const, path: 'a.ts', line: 1, text: 'x'.repeat(2_000) };
    const check = {
      verdict: 'open' as const,
      reviewer: { provider: 'codex', model: 'gpt', label: 'GPT-5.2' },
      found: 5,
      open: Array.from({ length: 5 }, () => finding),
      others: [],
      reason: 'The check did not finish',
    };
    const line = wrapUpBody([piece('Orders API', { check })])
      .split('\n')
      .find((entry) => entry.includes('check:'))!;
    expect(line).toContain('5 problems still open · The check did not finish');
    expect(line).toContain('2 more open');
    expect(line.length).toBeLessThan(1_000);
  });

  it('keeps every thread line and the closing instructions within one stored message', () => {
    const finding = { severity: 'high' as const, path: 'a.ts', line: 1, text: 'y'.repeat(3_000) };
    const check = {
      verdict: 'open' as const,
      reviewer: { provider: 'codex', model: 'gpt', label: 'GPT-5.2' },
      found: 3,
      open: [finding, finding, finding],
      others: [],
      reason: null,
    };
    const pieces = Array.from({ length: 40 }, (_, index) =>
      piece(`Thread ${index} ${'t'.repeat(90)}`, { check, proof: 'p'.repeat(3_000) }),
    ).map((item, index) => ({ ...item, id: `t${index}`, position: index }));
    const text = wrapUpBody(pieces);
    expect(text.length).toBeLessThanOrEqual(CHAT_MESSAGE_MAX);
    expect(text).toContain('Thread 39');
    expect(text.endsWith('This is a report and asks for no new work.')).toBe(true);
  });

  it('keeps the closing instructions and each check verdict with hundreds of threads', () => {
    const finding = { severity: 'high' as const, path: 'a.ts', line: 1, text: 'z'.repeat(500) };
    const check = {
      verdict: 'open' as const,
      reviewer: { provider: 'codex', model: 'gpt', label: 'GPT-5.2' },
      found: 5,
      open: Array.from({ length: 5 }, () => finding),
      others: [],
      reason: null,
    };
    const many = Array.from({ length: 300 }, (_, index) =>
      piece(`T${index} ${'t'.repeat(200)}`, { check, proof: 'p'.repeat(2_000) }),
    ).map((item, index) => ({ ...item, id: `t${index}`, position: index }));
    const text = wrapUpBody(many);
    expect(text.length).toBeLessThanOrEqual(CHAT_MESSAGE_MAX);
    expect(text.endsWith('This is a report and asks for no new work.')).toBe(true);
    const listed = text.split('\n').filter((line) => line.startsWith('“T'));
    expect(listed.length).toBeGreaterThan(0);
    for (const line of listed) expect(line).toContain('5 problems still open · 2 more open');
    expect(listed.length + Number(/(\d+) more threads are not listed/.exec(text)?.[1] ?? 0)).toBe(
      300,
    );

    const few = many.slice(0, 40);
    const lines = wrapUpBody(few)
      .split('\n')
      .filter((line) => line.startsWith('“T'));
    expect(lines).toHaveLength(40);
    for (const line of lines) expect(line).toContain('5 problems still open · 2 more open');
  });

  it('keeps a long stack within one stored message, merge order included', () => {
    const stack = Array.from({ length: 200 }, (_, index) =>
      piece(`s${index}`, {
        title: `S${index} ${'s'.repeat(100)}`,
        position: index,
        stackedOn: index === 0 ? null : `s${index - 1}`,
      }),
    );
    const text = wrapUpBody(stack);
    expect(text.length).toBeLessThanOrEqual(CHAT_MESSAGE_MAX);
    expect(text).toContain('Merge the stacked pull requests in this order: “S0');
    expect(text.endsWith('This is a report and asks for no new work.')).toBe(true);
  });

  it('gives the order to merge a stack, base first', () => {
    expect(wrapUpBody(PLAN)).toContain(
      'Merge the stacked pull requests in this order: “Orders API”, then “Orders page”.',
    );
    const chain = [
      piece('c', { position: 0, stackedOn: 'b' }),
      piece('b', { position: 1, stackedOn: 'a' }),
      piece('a', { position: 2 }),
      piece('alone', { position: 3 }),
    ];
    expect(mergeOrder(chain)).toEqual(['a', 'b', 'c']);
  });

  it('names no merge order when nothing is stacked', () => {
    const flat = [piece('a'), piece('b', { position: 1 })];
    expect(mergeOrder(flat)).toEqual([]);
    expect(wrapUpBody(flat)).not.toContain('Merge the stacked');
  });

  it('ignores a stack base that is no longer among the threads', () => {
    expect(mergeOrder([piece('b', { stackedOn: 'gone' })])).toEqual([]);
  });

  it('carries each thread’s reported proof on its own line, or none', () => {
    const body = wrapUpBody([
      piece('Orders API', { proof: 'pnpm test passed,\n12 tests.' }),
      piece('Docs', { position: 1, proof: null }),
    ]);
    expect(body).toContain('proof reported: pnpm test passed, 12 tests.');
    expect(body).toContain('proof reported: none');
  });

  it('shares one proof budget so a large plan keeps every line and the ask', () => {
    const many = Array.from({ length: 40 }, (_, index) =>
      piece(`T${index}`, { position: index, proof: 'p'.repeat(600) }),
    );
    const body = wrapUpBody(many);
    expect(body.length).toBeLessThan(20_000);
    expect(body).toContain(`proof reported: ${'p'.repeat(149)}…`);
    expect(body).toContain('“T39”');
    expect(body.endsWith('asks for no new work.')).toBe(true);
  });
});
