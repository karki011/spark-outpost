import { describe, expect, it } from 'vitest';
import type { MenuItemConstructorOptions } from 'electron';
import { editMenu } from './edit-menu.ts';
import type { HelpActions } from './help-menu.ts';

function pressAll(platform: 'mac' | 'windows', locked: boolean, pageFocused: boolean) {
  const page: string[] = [];
  const window: string[] = [];
  const actions = {
    locked,
    paneShortcut: (shortcut) => {
      page.push(shortcut);
      return pageFocused;
    },
    find: (command) => window.push(command),
  } as Partial<HelpActions> as HelpActions;
  const edit = editMenu(actions, platform).submenu as MenuItemConstructorOptions[];
  const items = edit.find((item) => item.label === 'Find')!.submenu as MenuItemConstructorOptions[];
  for (const item of items) (item.click as () => void)();
  return { items, page, window };
}

describe('Edit > Find', () => {
  it('names the standard Mac commands and leaves their keys to the focused surface', () => {
    const { items } = pressAll('mac', false, false);
    expect(items.map((item) => [item.label, item.accelerator])).toEqual([
      ['Find…', 'CommandOrControl+F'],
      ['Find Next', 'CommandOrControl+G'],
      ['Find Previous', 'Shift+CommandOrControl+G'],
      ['Use Selection for Find', 'CommandOrControl+E'],
    ]);
    expect(items.every((item) => item.registerAccelerator === false && item.enabled)).toBe(true);
  });

  it('goes to the page that has the focus, and only there', () => {
    const { page, window } = pressAll('mac', false, true);
    expect(page).toEqual(['find', 'find_next', 'find_previous', 'find_selection']);
    expect(window).toEqual([]);
  });

  it('goes to the Spark window otherwise', () => {
    expect(pressAll('mac', false, false).window).toEqual([
      'find',
      'find-next',
      'find-previous',
      'find-selection',
    ]);
    expect(pressAll('windows', false, false).window).toEqual([
      'find',
      'find-next',
      'find-previous',
    ]);
  });

  it('is dimmed and does nothing while Spark Outpost is locked', () => {
    for (const platform of ['mac', 'windows'] as const) {
      const { items, page, window } = pressAll(platform, true, true);
      expect(items.every((item) => item.enabled === false)).toBe(true);
      expect([page, window]).toEqual([[], []]);
    }
  });
});
