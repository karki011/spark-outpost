import { describe, expect, it } from 'vitest';
import { mergeUpdatedEnv } from './merge-env.ts';

describe('environment of an updated agent', () => {
  it('takes the new version’s value unless the user changed it', () => {
    expect(
      mergeUpdatedEnv({
        before: { MODE: 'old', REGION: 'us' },
        after: { MODE: 'new', REGION: 'us-2' },
        current: { MODE: 'old', REGION: 'eu' },
      }),
    ).toEqual({ MODE: 'new', REGION: 'eu' });
  });

  it('keeps what the user added and what the user removed', () => {
    expect(
      mergeUpdatedEnv({
        before: { REMOVED: '1' },
        after: { REMOVED: '1', ADDED: 'by the maker', OWN: 'theirs' },
        current: { OWN: 'mine' },
      }),
    ).toEqual({ OWN: 'mine', ADDED: 'by the maker' });
  });

  it('drops an unchanged value the new version no longer sets', () => {
    expect(mergeUpdatedEnv({ before: { OLD: '1' }, after: {}, current: { OLD: '1' } })).toEqual({});
  });

  it('changes nothing when the same version is installed again', () => {
    const plan = { MODE: 'acp', REMOVED: '1' };
    const current = { MODE: 'acp', KEY: 'mine' };

    expect(mergeUpdatedEnv({ before: plan, after: plan, current })).toEqual(current);
  });
});
