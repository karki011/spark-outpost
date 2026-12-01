import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FILTERS,
  addUserTag,
  filtersAreDefault,
  formatCost,
  formatTokens,
  listQuery,
  parseTag,
  removeUserTag,
  sinceOf,
  summaryQuery,
  userTagsOf,
} from './spark-run-model.ts';

const NOW = Date.parse('2026-12-01T10:25:30Z');

describe('time range', () => {
  it('rounds down to the hour so the query key holds still', () => {
    expect(sinceOf('week', NOW)).toBe('2026-11-24T10:00:00.000Z');
    expect(sinceOf('week', NOW + 20 * 60_000)).toBe(sinceOf('week', NOW));
    expect(sinceOf('day', NOW)).toBe('2026-11-30T10:00:00.000Z');
  });

  it('sends nothing for all time', () => {
    expect(sinceOf('all', NOW)).toBeNull();
    expect(summaryQuery({ ...DEFAULT_FILTERS, range: 'all' }, NOW)).toBe('');
  });
});

describe('filters to query', () => {
  it('defaults to the last 7 days', () => {
    expect(listQuery(DEFAULT_FILTERS, NOW)).toBe('since=2026-11-24T10%3A00%3A00.000Z');
    expect(filtersAreDefault(DEFAULT_FILTERS)).toBe(true);
  });

  it('maps every filter and repeats the tag parameter', () => {
    const filters = {
      status: 'needs_you' as const,
      way: 'tracked' as const,
      projectId: '4a1d5b1e-7c3d-4f08-9d9e-0d6a3a4b8e11',
      tags: ['team:billing', 'provider:claude'],
      text: '  login  ',
      range: 'all' as const,
    };
    const params = new URLSearchParams(listQuery(filters, NOW));
    expect(params.get('status')).toBe('needs_you');
    expect(params.get('way')).toBe('tracked');
    expect(params.get('project')).toBe(filters.projectId);
    expect(params.getAll('tag')).toEqual(['team:billing', 'provider:claude']);
    expect(params.get('q')).toBe('login');
    expect(params.has('since')).toBe(false);
    expect(filtersAreDefault(filters)).toBe(false);
  });

  it('keeps the status out of the counts so every count stays visible', () => {
    const params = new URLSearchParams(
      summaryQuery({ ...DEFAULT_FILTERS, status: 'failed', text: 'x' }, NOW),
    );
    expect(params.has('status')).toBe(false);
    expect(params.get('q')).toBe('x');
  });

  it('counts a changed range as a filter', () => {
    expect(filtersAreDefault({ ...DEFAULT_FILTERS, range: 'month' })).toBe(false);
  });
});

describe('parseTag', () => {
  it('reads key:value', () => {
    expect(parseTag(' team : billing ')).toEqual({
      ok: true,
      tag: { key: 'team', value: 'billing' },
    });
  });

  it('keeps colons inside the value', () => {
    expect(parseTag('link:a:b')).toEqual({ ok: true, tag: { key: 'link', value: 'a:b' } });
  });

  it('explains each failure in plain words', () => {
    const noColon = parseTag('billing');
    expect(noColon).toMatchObject({ ok: false });
    expect(noColon.ok ? '' : noColon.message).toContain('key:value');
    const badKey = parseTag('Team:billing');
    expect(badKey.ok ? '' : badKey.message).toContain('lowercase');
    const empty = parseTag('team:   ');
    expect(empty.ok ? '' : empty.message).toContain('value');
    const long = parseTag(`team:${'x'.repeat(65)}`);
    expect(long.ok).toBe(false);
  });
});

describe('user tags', () => {
  const current = [{ key: 'team', value: 'billing' }];

  it('leaves out the tags Spark derives', () => {
    expect(
      userTagsOf([
        { key: 'team', value: 'billing', derived: false },
        { key: 'provider', value: 'claude', derived: true },
      ]),
    ).toEqual(current);
  });

  it('adds a tag', () => {
    expect(addUserTag(current, 'area:ui')).toEqual({
      ok: true,
      tags: [...current, { key: 'area', value: 'ui' }],
    });
  });

  it('refuses a second tag with the same key', () => {
    const result = addUserTag(current, 'team:web');
    expect(result.ok ? '' : result.message).toContain('already has a team tag');
  });

  it('refuses a key Spark sets itself', () => {
    const result = addUserTag(current, 'provider:claude');
    expect(result.ok ? '' : result.message).toBe(
      'Spark sets the provider tag itself. Pick another key.',
    );
  });

  it('refuses a twenty-first tag', () => {
    const full = Array.from({ length: 20 }, (_, index) => ({ key: `k${index}`, value: 'v' }));
    const result = addUserTag(full, 'extra:1');
    expect(result.ok ? '' : result.message).toBe('A chat holds up to 20 tags.');
  });

  it('removes one tag by key and value', () => {
    expect(removeUserTag(current, { key: 'team', value: 'billing' })).toEqual([]);
    expect(removeUserTag(current, { key: 'team', value: 'other' })).toEqual(current);
  });
});

describe('formatting', () => {
  it('writes costs, marking estimates and tiny amounts', () => {
    expect(formatCost(null, null)).toBeNull();
    expect(formatCost(1.234, 'reported')).toBe('$1.23');
    expect(formatCost(1.234, 'estimated')).toBe('about $1.23');
    expect(formatCost(0.004, 'reported')).toBe('<$0.01');
    expect(formatCost(0, 'reported')).toBe('$0.00');
  });

  it('shortens token counts', () => {
    expect(formatTokens(null)).toBeNull();
    expect(formatTokens(850)).toBe('850');
    expect(formatTokens(2_450)).toBe('2.5k');
    expect(formatTokens(48_000)).toBe('48k');
    expect(formatTokens(3_400_000)).toBe('3.4M');
  });
});
