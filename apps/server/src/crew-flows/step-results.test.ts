import { describe, expect, it } from 'vitest';
import {
  NOT_CHECKED_MAX,
  parseStepReport,
  stepResultsBlock,
  storedRefusals,
} from './step-results.ts';

describe('reading a review step’s result block', () => {
  it('takes the outcome and the items that were not checked', () => {
    const reply = 'Looks fine.\n\nResult: partial\nNot checked: the migration; CI logs';
    expect(parseStepReport(reply)).toEqual({
      outcome: 'partial',
      notChecked: ['the migration', 'CI logs'],
    });
  });

  it('reads Markdown emphasis, any case, and the last Result line', () => {
    const reply = 'Result: blocked was my first guess.\n\n**Result:** `DONE`\n*Not checked:* none';
    expect(parseStepReport(reply)).toEqual({ outcome: 'done', notChecked: [] });
  });

  it('gives no outcome when the line is missing or unreadable', () => {
    expect(parseStepReport('All good.')).toEqual({ outcome: null, notChecked: [] });
    expect(parseStepReport('Result: maybe')).toEqual({ outcome: null, notChecked: [] });
    expect(parseStepReport(null)).toEqual({ outcome: null, notChecked: [] });
  });

  it('ignores a Not checked line before the Result line and caps the list', () => {
    expect(parseStepReport('Not checked: x\nResult: done').notChecked).toEqual([]);
    const many = Array.from({ length: 30 }, (_, index) => `item ${index}`).join('; ');
    expect(parseStepReport(`Result: partial\nNot checked: ${many}`).notChecked).toHaveLength(
      NOT_CHECKED_MAX,
    );
  });

  it('reads a decorated none as nothing left unchecked', () => {
    expect(parseStepReport('Result: done\nNot checked: **none**')).toEqual({
      outcome: 'done',
      notChecked: [],
    });
    expect(parseStepReport('Result: done\nNot checked: `None.`').notChecked).toEqual([]);
  });

  it('keeps underscores, hashes and stars inside the items', () => {
    const reply = '**Result:** partial\n- **Not checked:** src/user_roles.ts; issue #554; a*b';
    expect(parseStepReport(reply)).toEqual({
      outcome: 'partial',
      notChecked: ['src/user_roles.ts', 'issue #554', 'a*b'],
    });
  });

  it('drops stored refusals that are not the right shape', () => {
    expect(storedRefusals([{ what: 'a', reason: 'b' }, { what: 1 }, 'x'])).toEqual([
      { what: 'a', reason: 'b' },
    ]);
    expect(storedRefusals(null)).toEqual([]);
  });
});

describe('the results later steps see', () => {
  it('keeps the state and refusals of a step that failed with no outcome', () => {
    const lines = stepResultsBlock([
      {
        stepId: 'build',
        runId: null,
        state: 'failed',
        outcome: null,
        notChecked: [],
        refused: [{ what: 'pnpm build', reason: 'a review only reads' }],
      },
    ]);
    expect(lines.at(-1)).toBe(
      '- Step build: failed. Spark refused: pnpm build (a review only reads).',
    );
  });
});
