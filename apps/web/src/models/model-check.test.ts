import { describe, expect, it } from 'vitest';
import { checkResult, checkedLine } from './model-check.ts';

const NOW = Date.parse('2026-11-29T12:00:00Z');

describe('checkedLine', () => {
  it('says a list was never checked', () => {
    expect(checkedLine(null, NOW)).toBe('Model list not checked yet');
  });

  it('gives the time since the list was saved', () => {
    expect(checkedLine('2026-11-29T11:59:40Z', NOW)).toBe('Model list checked just now');
    expect(checkedLine('2026-11-29T09:00:00Z', NOW)).toBe('Model list checked 3 h ago');
  });
});

describe('checkResult', () => {
  it('says the lists are up to date when every agent answered', () => {
    expect(checkResult([])).toBe('Model lists are up to date.');
  });

  it('names the one agent that failed', () => {
    expect(checkResult(['Codex'])).toBe('Couldn’t check Codex. Try again.');
  });

  it('names every agent that failed', () => {
    expect(checkResult(['Claude', 'Codex'])).toBe('Couldn’t check Claude and Codex. Try again.');
    expect(checkResult(['Claude', 'Codex', 'Z.ai (GLM)'])).toBe(
      'Couldn’t check Claude, Codex and Z.ai (GLM). Try again.',
    );
  });
});
