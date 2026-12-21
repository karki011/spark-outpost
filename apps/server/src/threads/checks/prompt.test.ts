import { describe, expect, it } from 'vitest';
import { fixPrompt, NO_VERDICT, reviewOutcome, UNREAD_FINDINGS } from './prompt.ts';

describe('reviewOutcome', () => {
  it('reads findings with their severity and place', () => {
    const reply = '[High] src/a.ts:12 Login breaks.\n[Low] Rename x.\n\nVerdict: findings';
    expect(reviewOutcome(reply)).toEqual({
      done: true,
      findings: [
        { severity: 'high', path: 'src/a.ts', line: 12, text: 'Login breaks.' },
        { severity: 'low', path: null, line: null, text: 'Rename x.' },
      ],
    });
  });

  it('passes on a pass verdict or a reply that says nothing was found', () => {
    expect(reviewOutcome('Looks right.\n\n**Verdict:** pass')).toEqual({
      done: true,
      findings: [],
    });
    expect(reviewOutcome('No findings.')).toEqual({ done: true, findings: [] });
  });

  it('keeps only Medium and Low findings as non-blocking', () => {
    const outcome = reviewOutcome('[Medium] Slow loop.\nVerdict: pass');
    expect(outcome).toEqual({
      done: true,
      findings: [{ severity: 'medium', path: null, line: null, text: 'Slow loop.' }],
    });
  });

  it('reads passed and passes as a pass verdict', () => {
    expect(reviewOutcome('All good.\n\nVerdict: passed')).toEqual({ done: true, findings: [] });
    expect(reviewOutcome('**Verdict:** passes')).toEqual({ done: true, findings: [] });
  });

  it('is not done when the verdict is findings but none could be read', () => {
    expect(reviewOutcome('The date math is wrong.\n\nVerdict: findings')).toEqual({
      done: false,
      reason: UNREAD_FINDINGS,
    });
  });

  it('is not done when there is no verdict and nothing was listed', () => {
    expect(reviewOutcome('I looked at it.')).toEqual({ done: false, reason: NO_VERDICT });
  });
});

describe('fixPrompt', () => {
  it('lists each finding with its place and marks the message as Spark-written', () => {
    const text = fixPrompt([{ severity: 'critical', path: 'a.ts', line: 3, text: 'Drops data.' }]);
    expect(text).toMatch(/^\[Written by Spark, not by the user\.\]/);
    expect(text).toContain('- [Critical] a.ts:3 Drops data.');
    expect(text).toContain('Result:');
  });
});
