import type { MenuItemConstructorOptions } from 'electron';
import type { FindCommand } from '@spark-outpost/contracts';
import type { HelpActions, MenuPaneShortcut } from './help-menu.ts';

type MenuPlatform = 'mac' | 'windows';

const MAC_FIND_KEYS: Record<FindCommand, string> = {
  find: 'CommandOrControl+F',
  'find-next': 'CommandOrControl+G',
  'find-previous': 'Shift+CommandOrControl+G',
  'find-selection': 'CommandOrControl+E',
};

const WINDOWS_FIND_KEYS = {
  find: 'Control+F',
  'find-next': 'F3',
  'find-previous': 'Shift+F3',
} satisfies Partial<Record<FindCommand, string>>;

const PAGE_SHORTCUTS: Record<FindCommand, MenuPaneShortcut> = {
  find: 'find',
  'find-next': 'find_next',
  'find-previous': 'find_previous',
  'find-selection': 'find_selection',
};

function findMenu(actions: HelpActions, platform: MenuPlatform): MenuItemConstructorOptions {
  const item = (label: string, command: FindCommand, accelerator: string) => ({
    label,
    accelerator,
    enabled: !actions.locked,
    registerAccelerator: false,
    click: () => {
      if (actions.locked || actions.paneShortcut(PAGE_SHORTCUTS[command])) return;
      actions.find(command);
    },
  });
  const keys = platform === 'mac' ? MAC_FIND_KEYS : WINDOWS_FIND_KEYS;
  const submenu = [
    item('Find…', 'find', keys.find),
    item('Find Next', 'find-next', keys['find-next']),
    item('Find Previous', 'find-previous', keys['find-previous']),
  ];
  if (platform === 'mac') {
    submenu.push(item('Use Selection for Find', 'find-selection', MAC_FIND_KEYS['find-selection']));
  }
  return { label: 'Find', submenu };
}

export function editMenu(actions: HelpActions, platform: MenuPlatform): MenuItemConstructorOptions {
  const start: MenuItemConstructorOptions[] = [
    { role: 'undo' },
    { role: 'redo' },
    { type: 'separator' },
    { role: 'cut' },
    { role: 'copy' },
    { role: 'paste' },
  ];
  const find: MenuItemConstructorOptions[] = [{ type: 'separator' }, findMenu(actions, platform)];
  if (platform === 'windows') {
    const end: MenuItemConstructorOptions[] = [
      { role: 'delete' },
      { type: 'separator' },
      { role: 'selectAll' },
    ];
    return { role: 'editMenu', submenu: [...start, ...end, ...find] };
  }
  return {
    role: 'editMenu',
    submenu: [
      ...start,
      { role: 'pasteAndMatchStyle' },
      { role: 'delete' },
      { role: 'selectAll' },
      ...find,
      { type: 'separator' },
      {
        label: 'Substitutions',
        submenu: [
          { role: 'showSubstitutions' },
          { type: 'separator' },
          { role: 'toggleSmartQuotes' },
          { role: 'toggleSmartDashes' },
          { role: 'toggleTextReplacement' },
        ],
      },
      { label: 'Speech', submenu: [{ role: 'startSpeaking' }, { role: 'stopSpeaking' }] },
    ],
  };
}
