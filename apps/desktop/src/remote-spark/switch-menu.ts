import { Menu, type BrowserWindow, type MenuItemConstructorOptions } from 'electron';
import { STRIP_HEIGHT } from './strip.ts';

export type SwitchChoice =
  { to: 'local' } | { to: 'spark'; id: string } | { to: 'add' } | { to: 'manage' };

export interface SwitchMenu {
  local: string;
  current: string;
  sparks: readonly { id: string; name: string }[];
  offline(id: string): boolean;
}

export const ADD_COMPUTER = 'Add a computer…';
export const MANAGE_COMPUTERS = 'Manage computers…';
export const OFFLINE_SUFFIX = ' (Offline)';

const MENU_LEFT = 12;

export function switchMenuItems(
  menu: SwitchMenu,
  choose: (choice: SwitchChoice) => void,
): MenuItemConstructorOptions[] {
  return [
    { label: menu.local, type: 'checkbox', checked: false, click: () => choose({ to: 'local' }) },
    ...menu.sparks.map(({ id, name }): MenuItemConstructorOptions => ({
      label: menu.offline(id) ? `${name}${OFFLINE_SUFFIX}` : name,
      type: 'checkbox',
      checked: id === menu.current,
      click: () => {
        if (id !== menu.current) choose({ to: 'spark', id });
      },
    })),
    { type: 'separator' },
    { label: ADD_COMPUTER, click: () => choose({ to: 'add' }) },
    { label: MANAGE_COMPUTERS, click: () => choose({ to: 'manage' }) },
  ];
}

export function popUpSwitchMenu(window: BrowserWindow, items: MenuItemConstructorOptions[]): void {
  Menu.buildFromTemplate(items).popup({ window, x: MENU_LEFT, y: STRIP_HEIGHT });
}
