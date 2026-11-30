import { describe, expect, it } from 'vitest';
import { phrasesFrom } from './phrases.ts';

describe('phrasesFrom', () => {
  it('counts each line once per message and puts the most used first', () => {
    const phrases = phrasesFrom([
      'Run pnpm check and fix it\nthen commit',
      'Open the settings page',
      'Run pnpm check and fix it\nRun pnpm check and fix it',
    ]);
    expect(phrases).toEqual([
      { text: 'Run pnpm check and fix it', count: 2 },
      { text: 'then commit', count: 1 },
      { text: 'Open the settings page', count: 1 },
    ]);
  });

  it('skips short lines, hidden values and lines that look like a secret', () => {
    const phrases = phrasesFrom([
      'ok',
      'Use the key [redacted:api-key] here',
      'export OPENAI_API_KEY=sk-proj-abcdefghijklmnopqrstuvwxyz0123456789ABCD',
      'Fix the flaky sign-ins test',
    ]);
    expect(phrases.map((phrase) => phrase.text)).toEqual(['Fix the flaky sign-ins test']);
  });
});
