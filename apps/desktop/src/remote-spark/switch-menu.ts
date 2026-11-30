import { Menu, type BaseWindow, type MenuItemConstructorOptions } from 'electron';
import type { RemoteSparkPlace } from '@spark-outpost/contracts';
import { MENU_POINT, placeActions } from './strip.ts';

export type SwitchChoice =
  | { to: 'local' }
  | { to: 'spark'; id: string }
  | { to: 'add' }
  | { to: 'manage' }
  | { to: 'place'; place: RemoteSparkPlace };

export interface SwitchMenu {
  local: string;
  current: string;
  sparks: readonly { id: string; name: string }[];
  offline(id: string): boolean;
}

export interface TileMenu {
  hostname: string;
  place: RemoteSparkPlace;
  movable: boolean;
  computers: SwitchMenu;
}

export const ADD_COMPUTER = 'Add a computer…';
export const MANAGE_COMPUTERS = 'Manage computers…';
export const OFFLINE_SUFFIX = ' (Offline)';
export const PLACE_LABELS: Record<RemoteSparkPlace, string> = {
  window: 'Open in new window',
  here: 'Show in main window',
};

function computerItems(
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
  ];
}

export function tileMenuItems(
  menu: TileMenu,
  choose: (choice: SwitchChoice) => void,
): MenuItemConstructorOptions[] {
  const places = placeActions(menu.place, menu.movable).map(
    (place): MenuItemConstructorOptions => ({
      label: PLACE_LABELS[place],
      click: () => choose({ to: 'place', place }),
    }),
  );
  const address: MenuItemConstructorOptions[] = [
    { label: menu.hostname, enabled: false },
    { type: 'separator' },
  ];
  if (menu.place === 'window') return [...address, ...places];
  return [
    ...address,
    ...computerItems(menu.computers, choose),
    { type: 'separator' },
    ...(places.length > 0 ? [...places, { type: 'separator' as const }] : []),
    { label: ADD_COMPUTER, click: () => choose({ to: 'add' }) },
    { label: MANAGE_COMPUTERS, click: () => choose({ to: 'manage' }) },
  ];
}

export function popUpTileMenu(window: BaseWindow, items: MenuItemConstructorOptions[]): void {
  Menu.buildFromTemplate(items).popup({ window, ...MENU_POINT });
}
