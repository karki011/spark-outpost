import { describe, expect, it } from 'vitest';
import { boxIntent, unknownSparkLine } from './handoff-model.ts';

const SPARKS = [
  { id: '1', name: 'Juniper' },
  { id: '2', name: 'Juniper Blue' },
];

describe('boxIntent', () => {
  it('treats text with no leading @ as a question for the assistant', () => {
    expect(boxIntent('  What needs me?  ', SPARKS)).toEqual({
      kind: 'ask',
      question: 'What needs me?',
    });
    expect(boxIntent('mail sam@example.com', SPARKS).kind).toBe('ask');
  });

  it('finds the Spark whatever its case and takes the rest as the request', () => {
    expect(boxIntent('@juniper, review #612', SPARKS)).toEqual({
      kind: 'handoff',
      spark: SPARKS[0],
      request: 'review #612',
    });
  });

  it('prefers the longest name that matches', () => {
    expect(boxIntent('@Juniper Blue check the logs', SPARKS)).toMatchObject({
      spark: SPARKS[1],
      request: 'check the logs',
    });
  });

  it('does not match a name that only starts the word', () => {
    expect(boxIntent('@Junipers check', SPARKS)).toEqual({ kind: 'unknown', name: 'Junipers' });
  });

  it('asks for a request when only the name was typed', () => {
    expect(boxIntent('@Juniper', SPARKS)).toEqual({ kind: 'no-request', spark: SPARKS[0] });
  });
});

describe('unknownSparkLine', () => {
  it('lists the Sparks there are, or says there are none yet', () => {
    expect(unknownSparkLine('Nobody', SPARKS)).toBe(
      'No Spark called Nobody. Sparks: Juniper, Juniper Blue.',
    );
    expect(unknownSparkLine('Nobody', [])).toBe('No Spark called Nobody. Sparks: none yet.');
  });
});
