// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  approvalAttentionKey,
  type ConversationSummary,
  type TeammateView,
} from '@spark-outpost/contracts';
import { sparkView } from '../sparks-page/spark-test-support.ts';
import { NeedsFeed } from './NeedsFeed.tsx';
import { needsYou } from './home-model.ts';
import { questionChat, waitingChat } from './home-test-support.ts';
import { feedRows } from './needs-model.ts';
import { needOwner } from './needs-owner.ts';

afterEach(cleanup);

const NOW = Date.parse('2026-12-13T12:00:00Z');

function feed(chats: ConversationSummary[], sparks: TeammateView[] = []) {
  const onOpen = vi.fn();
  render(<NeedsFeed rows={feedRows(needsYou(chats), NOW)} sparks={sparks} onOpen={onOpen} />);
  return { onOpen, rows: screen.getAllByRole('listitem') };
}

function buttonsOf(row: HTMLElement): string[] {
  return within(row)
    .getAllByRole('button')
    .map((button) => `${button.textContent}:${button.className}`);
}

describe('Needs you on Home', () => {
  it('answers an ordinary permission card in place, with one outlined action and no primary', () => {
    const { rows } = feed([waitingChat(1, 'Deploy the site')]);

    expect(buttonsOf(rows[0]!)).toEqual([
      'Allow:btn sm line',
      'Deny:btn sm ghost',
      'Answer:btn sm ghost',
    ]);
  });

  it('keeps only Answer on a card that is not an ordinary permission', () => {
    const question = questionChat(2, 'Which retry policy?');
    const { rows, onOpen } = feed([question]);

    expect(buttonsOf(rows[0]!)).toEqual(['Answer:btn sm line']);
    fireEvent.click(within(rows[0]!).getByRole('button', { name: 'Answer: Which retry policy?' }));
    expect(onOpen).toHaveBeenCalledWith(question);
  });

  it('names the one Spark that owns an item, and no one for a chat with no Spark', () => {
    const juniper = sparkView('Juniper');
    const owned = waitingChat(3, 'Migrate threads', {
      teammate: { id: juniper.id, name: 'Juniper', role: '', face: juniper.face },
    });
    const { rows } = feed([owned, waitingChat(4, 'Fix the flaky spec')], [juniper]);

    expect(rows[0]!.querySelector('.hrow-owner')?.textContent).toBe('Juniper · ');
    expect(rows[1]!.querySelector('.hrow-owner')).toBeNull();
  });
});

describe('needOwner', () => {
  const pip = sparkView('Pip');
  const linkedToPip = waitingChat(5, 'Ask Wren to look too', {
    teammate: { id: pip.id, name: 'Pip', role: '', face: pip.face },
  });

  it('gives a card raised by another Spark’s job to that Spark, not the chat’s Spark', () => {
    const key = approvalAttentionKey(linkedToPip.attention!.approvalId!);
    const wren = sparkView('Wren', { needsYou: 1, needsYouKeys: [key] });

    expect(needOwner(linkedToPip, [pip, wren])?.name).toBe('Wren');
  });

  it('falls back to the Spark linked to the chat, then to no one', () => {
    expect(needOwner(linkedToPip, [pip])?.name).toBe('Pip');
    expect(needOwner(waitingChat(6, 'No Spark here'), [pip])).toBeNull();
  });
});
