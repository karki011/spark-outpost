import { describe, expect, it } from 'vitest';
import {
  SUGGESTION_LINE_MAX,
  SUGGESTION_TITLE_MAX,
  THREAD_SUGGESTIONS_MAX,
} from '@spark-outpost/contracts';
import { buildReport, replySuggestions, reportText, type ReportFacts } from './report.ts';

const FACTS: ReportFacts = {
  status: 'ready_for_review',
  branch: 'spark/orders-api',
  committed: true,
  pushed: false,
  pullRequest: null,
};

function reply(...lines: string[]): string {
  return ['The endpoint is in.', 'Changed: GET /orders.', 'Risks: None', ...lines].join('\n');
}

describe('suggested threads in a report', () => {
  it('reads one bullet per piece as a title and a line', () => {
    const text = reply(
      'Suggested threads:',
      '- Refund endpoint: Add POST /refunds with the same auth.',
      '- **Docs** — Describe the new totals.',
      '1. Web client - Show total_cents on the order page.',
      'Blockers: None',
    );
    const report = buildReport({ status: 'succeeded', reply: text, error: null }, FACTS);
    expect(report.suggested).toEqual([
      { title: 'Refund endpoint', line: 'Add POST /refunds with the same auth.' },
      { title: 'Docs', line: 'Describe the new totals.' },
      { title: 'Web client', line: 'Show total_cents on the order page.' },
    ]);
    expect(report.blockers).toBe('None');
    expect(report.risks).toBe('None');
  });

  it('reads a piece written on the label line, and bullets after it', () => {
    expect(
      replySuggestions(
        reply('Suggested threads: Refund endpoint: POST /refunds', '- Docs: Describe totals'),
      ),
    ).toEqual([
      { title: 'Refund endpoint', line: 'POST /refunds' },
      { title: 'Docs', line: 'Describe totals' },
    ]);
  });

  it('reads None, an empty section and no section as no suggestions', () => {
    expect(replySuggestions(reply('Suggested threads: None'))).toEqual([]);
    expect(replySuggestions(reply('Suggested threads:', '- None.'))).toEqual([]);
    expect(replySuggestions(reply('Suggested threads:'))).toEqual([]);
    expect(replySuggestions(reply())).toEqual([]);
  });

  it('keeps a piece with no line as a title alone', () => {
    expect(replySuggestions(reply('Suggested threads:', '- Refund endpoint'))).toEqual([
      { title: 'Refund endpoint', line: '' },
    ]);
  });

  it('ends the section at the next label and keeps that text out of it', () => {
    const text = reply('Suggested threads:', '- Docs: Describe totals', 'Next steps: ship it');
    const report = buildReport({ status: 'succeeded', reply: text, error: null }, FACTS);
    expect(report.suggested).toEqual([{ title: 'Docs', line: 'Describe totals' }]);
    expect(report.said).toContain('Next steps: ship it');
  });

  it('caps the count, the title and the line', () => {
    const many = Array.from({ length: 9 }, (_, index) => `- Piece ${index}: Do part ${index}`);
    expect(replySuggestions(reply('Suggested threads:', ...many))).toHaveLength(
      THREAD_SUGGESTIONS_MAX,
    );
    const [long] = replySuggestions(
      reply('Suggested threads:', `- ${'T'.repeat(400)}: ${'w '.repeat(400)}`),
    );
    expect(long!.title.length).toBeLessThanOrEqual(SUGGESTION_TITLE_MAX);
    expect(long!.line.length).toBeLessThanOrEqual(SUGGESTION_LINE_MAX);
    expect(long!.title.endsWith('…')).toBe(true);
  });

  it('writes the suggestions with their ids into the report text', () => {
    const report = buildReport(
      {
        status: 'succeeded',
        reply: reply('Suggested threads:', '- Docs: Describe totals'),
        error: null,
      },
      FACTS,
    );
    const id = '11111111-1111-4111-8111-111111111111';
    expect(reportText(report, [id])).toContain(
      `Suggested threads:\n- Docs: Describe totals (suggestion ${id})`,
    );
    expect(reportText({ ...report, suggested: [] })).not.toContain('Suggested threads');
  });

  it('reads a heading with no colon followed by bare title lines', () => {
    for (const heading of ['Suggested threads', '**Suggested threads**', '## Suggested threads']) {
      expect(
        replySuggestions(
          reply(
            heading,
            'Docs: Describe discount in README.md.',
            'Refund endpoint — Add POST /refunds.',
            '',
            'Blockers: None',
          ),
        ),
      ).toEqual([
        { title: 'Docs', line: 'Describe discount in README.md.' },
        { title: 'Refund endpoint', line: 'Add POST /refunds.' },
      ]);
    }
    expect(replySuggestions(reply('Suggested threads', '', '- Docs: Describe discount'))).toEqual([
      { title: 'Docs', line: 'Describe discount' },
    ]);
  });

  it('stops a heading with no colon at the first line that is not a piece', () => {
    const text = reply(
      'Suggested threads',
      'Docs: Describe discount in README.md.',
      'That is all for now, thanks for reading.',
      'Cleanup: remove the old helper.',
    );
    expect(replySuggestions(text)).toEqual([
      { title: 'Docs', line: 'Describe discount in README.md.' },
    ]);
    const report = buildReport({ status: 'succeeded', reply: text, error: null }, FACTS);
    expect(report.said).toContain('That is all for now');
  });

  it('ends the bare pieces at the first blank line after a piece', () => {
    const text = reply(
      'Suggested threads',
      'Docs: Describe discount in README.md.',
      '',
      'Next step: run the tests locally.',
    );
    expect(replySuggestions(text)).toEqual([
      { title: 'Docs', line: 'Describe discount in README.md.' },
    ]);
    const report = buildReport({ status: 'succeeded', reply: text, error: null }, FACTS);
    expect(report.said).toContain('Next step: run the tests locally.');
  });

  it('reads no suggestions from prose that only mentions suggested threads', () => {
    expect(
      replySuggestions(
        [
          'Suggested threads are a way to split the work.',
          'Docs: Describe discount in README.md.',
          'I suggested threads to the camp last time.',
          'Refund endpoint: Add POST /refunds.',
        ].join('\n'),
      ),
    ).toEqual([]);
    expect(
      replySuggestions(reply('Suggested threads', 'Nothing else is worth splitting out.')),
    ).toEqual([]);
  });

  it('keeps bare lines after a colon label out of the suggestions', () => {
    expect(
      replySuggestions(reply('Suggested threads: None', 'Note: the README already covers it.')),
    ).toEqual([]);
  });
});
