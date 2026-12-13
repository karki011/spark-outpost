// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { ConversationSummary } from '@spark-outpost/contracts';
import { WorkingSet } from './WorkingSet.tsx';

const chat = (title: string) => ({ id: title, title, archivedAt: null }) as ConversationSummary;
const review = (title: string, needsYou: boolean) => ({
  chat: chat(title),
  clean: false,
  needsYou,
  word: needsYou ? 'Needs you' : 'Done',
  line: needsYou ? 'Stopped' : 'Finished',
  attentionKey: null,
});

describe('WorkingSet', () => {
  it('lists Needs you rows above running and finished chats', () => {
    render(
      <WorkingSet
        running={[{ chat: chat('Building'), step: 'Reading', provider: null, percent: null }]}
        review={[review('Finished one', false), review('Stopped one', true)]}
        loading={false}
        projectName={() => 'shop'}
        onOpen={() => {}}
        onReview={() => {}}
      />,
    );
    const rows = within(screen.getByRole('list', { name: 'Working set' })).getAllByRole('listitem');
    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringContaining('Stopped one'),
      expect.stringContaining('Building'),
      expect.stringContaining('Finished one'),
    ]);
  });
});
