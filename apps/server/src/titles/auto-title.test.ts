import { describe, expect, it } from 'vitest';
import { decideAutoTitle, decideLiveTitle, fallbackTitle } from './auto-title.ts';

const fresh = { title: 'please move the date helpers', source: 'message' as const, category: null };

describe('fallback title', () => {
  it('names the category and the main file', () => {
    expect(fallbackTitle('refactor', 'Split src/utils/format.ts into smaller files')).toBe(
      'Refactor · format.ts',
    );
  });

  it('uses a short topic when no file is named, and nothing without a category', () => {
    expect(fallbackTitle('research', 'Why does the date divider show twice?')).toBe(
      'Research · date divider show',
    );
    expect(fallbackTitle(null, 'Fix format.ts')).toBeNull();
    expect(fallbackTitle('question', '??')).toBeNull();
  });
});

describe('auto title decision', () => {
  const turn = { suggested: 'Move date helpers', category: 'refactor' as const, request: 'x' };

  it('replaces a message title with the agent title', () => {
    expect(decideAutoTitle(fresh, turn)).toEqual({
      title: 'Move date helpers',
      origin: 'agent',
      category: 'refactor',
    });
  });

  it('falls back to category and topic when the agent gave no title', () => {
    expect(
      decideAutoTitle(fresh, { suggested: null, category: 'feature', request: 'Add dark mode' }),
    ).toEqual({ title: 'Feature · dark mode', origin: 'fallback', category: 'feature' });
  });

  it('never touches a title the user chose', () => {
    expect(decideAutoTitle({ ...fresh, source: 'user' }, turn)).toBeNull();
  });

  it('retitles a question title once the chat turns into project work', () => {
    const refused = {
      title: 'Cannot run shell commands here',
      source: 'auto' as const,
      category: 'question' as const,
    };
    expect(
      decideAutoTitle(refused, { ...turn, suggested: 'Run ls and curl', category: 'config' }),
    ).toEqual({ title: 'Run ls and curl', origin: 'agent', category: 'config' });
    expect(decideAutoTitle(refused, { ...turn, category: 'question' })).toBeNull();
  });

  it('retitles an auto title only when the task clearly changed', () => {
    const titled = {
      title: 'Move date helpers',
      source: 'auto' as const,
      category: 'refactor' as const,
    };
    expect(decideAutoTitle(titled, { ...turn, suggested: 'Tidy helpers' })).toBeNull();
    expect(
      decideAutoTitle({ ...titled, category: null }, { ...turn, category: 'docs' }),
    ).toBeNull();
    expect(
      decideAutoTitle(titled, {
        suggested: 'Document date helpers',
        category: 'docs',
        request: 'x',
      }),
    ).toEqual({ title: 'Document date helpers', origin: 'agent', category: 'docs' });
  });
});

describe('a title the agent session reports during a turn', () => {
  const chat = {
    title: 'please move the date helpers',
    source: 'message' as const,
    hasLinkedTicket: false,
    namesSparkSent: [],
  };

  it('replaces the first-message title and an earlier automatic title', () => {
    expect(decideLiveTitle(chat, 'Move the date helpers')).toBe('show');
    expect(decideLiveTitle({ ...chat, source: 'auto' }, 'Move the date helpers')).toBe('show');
  });

  it('never replaces a title the user chose', () => {
    expect(decideLiveTitle({ ...chat, source: 'user' }, 'Move the date helpers')).toBe('keep');
  });

  it('leaves a chat with a linked ticket alone', () => {
    expect(decideLiveTitle({ ...chat, hasLinkedTicket: true }, 'Move the date helpers')).toBe(
      'keep',
    );
  });

  it('skips a title the chat already has, and an empty one', () => {
    expect(decideLiveTitle(chat, chat.title)).toBe('keep');
    expect(decideLiveTitle(chat, '')).toBe('keep');
  });

  it("treats a name Spark sent to one of the chat's sessions as an echo", () => {
    const named = { ...chat, namesSparkSent: ['Spark Outpost chat', 'My old name'] };
    expect(decideLiveTitle(named, 'My old name')).toBe('echo');
    expect(decideLiveTitle({ ...named, source: 'user' }, 'My old name')).toBe('echo');
    expect(decideLiveTitle(named, 'Move the date helpers')).toBe('show');
  });
});
