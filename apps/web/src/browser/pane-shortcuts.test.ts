import { describe, expect, it } from 'vitest';
import type { BrowserPaneTab, BrowserShortcut } from '@spark-outpost/contracts';
import { runPaneShortcut } from './pane-shortcuts.ts';

const PAGE = { id: 't1', active: true, url: 'https://example.com/', error: null };

function run(shortcut: BrowserShortcut, text?: string, change: Partial<BrowserPaneTab> = {}) {
  const asked: unknown[] = [];
  const tab = { ...PAGE, ...change } as BrowserPaneTab;
  const commands = {
    send: (command: unknown) => asked.push(command),
    close: () => undefined,
    ask: async () => undefined,
  };
  const ui = {
    focusAddress: () => undefined,
    copiedUrl: () => undefined,
    find: (kind: string, wanted?: string) => asked.push([kind, wanted]),
  };
  runPaneShortcut(commands, [tab], shortcut, ui, text);
  return asked;
}

describe('find shortcuts in a Browser pane', () => {
  it('open, step and take the selected text of the page', () => {
    expect(run('find')).toEqual([['open', undefined]]);
    expect(run('find_next')).toEqual([['next', undefined]]);
    expect(run('find_previous')).toEqual([['previous', undefined]]);
    expect(run('find_selection', 'camp')).toEqual([['selection', 'camp']]);
  });

  it('do nothing for a selection command with no text', () => {
    expect(run('find_selection')).toEqual([]);
  });

  it('do nothing on an empty tab or one that failed to load', () => {
    for (const shortcut of ['find', 'find_next', 'find_previous'] as const) {
      expect(run(shortcut, undefined, { url: '' })).toEqual([]);
      expect(run(shortcut, undefined, { error: 'No answer' })).toEqual([]);
    }
  });
});
