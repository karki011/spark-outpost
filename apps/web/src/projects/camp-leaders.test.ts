import { describe, expect, it } from 'vitest';
import type { Project, TeammateView } from '@spark-outpost/contracts';
import { campLeaders, leaderOfChat, ledByText } from './camp-leaders.ts';

const JUNIPER = { id: 'j', name: 'Juniper' } as TeammateView;

const camp = (id: string, conversation: string | null, leader: string | null) =>
  ({ id, campConversationId: conversation, campLeaderTeammateId: leader }) as Project;

describe('camp leaders', () => {
  const leaders = campLeaders(
    [camp('shop', 'c-shop', 'j'), camp('depot', 'c-depot', null), camp('new', null, 'j')],
    [JUNIPER],
  );

  it('maps a led camp and its camp conversation to the Spark', () => {
    expect(leaders.byCamp.get('shop')).toBe(JUNIPER);
    expect(leaders.byCamp.get('new')).toBe(JUNIPER);
    expect(leaders.byConversation.get('c-shop')).toBe(JUNIPER);
  });

  it('has nothing for a camp with no leader', () => {
    expect(leaders.byCamp.has('depot')).toBe(false);
    expect(leaders.byConversation.has('c-depot')).toBe(false);
  });

  it('has nothing once the Spark is gone', () => {
    expect(campLeaders([camp('shop', 'c-shop', 'j')], []).byCamp.size).toBe(0);
  });

  it('gives the leader to the camp conversation and to the threads that report to it', () => {
    expect(leaderOfChat(leaders, { id: 'c-shop', projectIds: ['shop'] })).toBe(JUNIPER);
    expect(
      leaderOfChat(leaders, { id: 't1', projectIds: [], parent: { id: 'c-shop', title: 'x' } }),
    ).toBe(JUNIPER);
    expect(
      leaderOfChat(leaders, { id: 't2', projectIds: [], parent: { id: 'c-depot', title: 'x' } }),
    ).toBeNull();
  });

  it('gives the leader to a thread the user started in the camp, which has no parent', () => {
    expect(leaderOfChat(leaders, { id: 'mine', projectIds: ['shop'] })).toBe(JUNIPER);
    expect(leaderOfChat(leaders, { id: 'other', projectIds: ['depot', 'shop'] })).toBeNull();
    expect(leaderOfChat(leaders, { id: 'loose', projectIds: [] })).toBeNull();
  });

  it('words the line', () => {
    expect(ledByText('Juniper')).toBe('Led by Juniper');
  });
});
