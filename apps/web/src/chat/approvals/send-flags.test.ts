import { describe, expect, it } from 'vitest';
import { sentOutParts, sentOutTitle } from '@spark-outpost/contracts';
import { sendFlag } from './send-flag-fixture.ts';
import { groupSendFlags, sendFlagState, sendFlagSummary } from './send-flags.ts';

const crossing = sendFlag(9, { rail: 'force_push', title: 'Claude force-pushed' });

describe('send flag titles', () => {
  it('reads the agent, the destination and what was read back out of a title', () => {
    const title = sentOutTitle('Claude', 'to example.com', ['.env', 'web page https://a.test']);
    expect(sentOutParts(title)).toEqual({
      agent: 'Claude',
      target: 'to example.com',
      read: '.env, web page https://a.test',
    });
    expect(sentOutParts('Claude sent data out through git push')).toEqual({
      agent: 'Claude',
      target: 'out through git push',
      read: null,
    });
    expect(sentOutParts('Claude force-pushed')).toBeNull();
  });
});

describe('grouping a turn’s flags', () => {
  it('leaves one send flag as its own line', () => {
    const only = sendFlag(1);
    expect(groupSendFlags([only])).toEqual([
      { id: only.id, createdAt: only.createdAt, flags: [only] },
    ]);
  });

  it('puts every send flag in one group at the first one, and leaves other kinds alone', () => {
    const sends = [sendFlag(3), sendFlag(1), sendFlag(2)];
    const groups = groupSendFlags([sends[0]!, crossing, sends[1]!, sends[2]!]);
    expect(groups.map((group) => group.flags.map((flag) => flag.id))).toEqual([
      [crossing.id],
      [sends[1]!.id, sends[2]!.id, sends[0]!.id],
    ]);
    expect(groups[1]).toMatchObject({ id: sends[1]!.id, createdAt: sends[1]!.createdAt });
  });

  it('never groups other kinds with each other', () => {
    const other = sendFlag(8, { rail: 'outside_write', title: 'Claude wrote outside' });
    expect(groupSendFlags([crossing, other])).toHaveLength(2);
  });
});

describe('the grouped line', () => {
  it('counts sites and names web pages when that is all that was read', () => {
    expect(sendFlagSummary([sendFlag(1), sendFlag(2), sendFlag(3)])).toBe(
      'Claude sent data to 3 sites after reading web pages',
    );
  });

  it('says places when a send is not to a site, and names other reads', () => {
    const push = sendFlag(2, {
      title: sentOutTitle('Claude', 'out through git push', ['.env', 'a', 'b', 'c']),
    });
    expect(sendFlagSummary([sendFlag(1), push])).toBe(
      'Claude sent data to 2 places after reading web pages and other sensitive data',
    );
    expect(sendFlagSummary([push, push])).toBe(
      'Claude sent data to 2 places after reading sensitive data',
    );
  });

  it('leaves out the reads when no title has them and the agent when they differ', () => {
    const bare = sendFlag(1, { title: 'Claude sent data to a.test' });
    const codex = sendFlag(2, { title: 'Codex sent data to b.test' });
    expect(sendFlagSummary([bare, codex])).toBe('Agents sent data to 2 sites');
  });

  it('says how many are dismissed', () => {
    const gone = sendFlag(2, { status: 'dismissed' });
    expect(sendFlagState([sendFlag(1), sendFlag(3)])).toBeNull();
    expect(sendFlagState([sendFlag(1), gone])).toBe('1 dismissed.');
    expect(sendFlagState([gone, gone])).toBe('Dismissed.');
  });
});
