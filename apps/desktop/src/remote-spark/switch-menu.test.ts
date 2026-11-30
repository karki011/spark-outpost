import { beforeEach, describe, expect, it, vi } from 'vitest';
import { desk } from './electron.fixture.ts';
import {
  HOST,
  ID,
  open,
  openTileMenu,
  OTHER_ID,
  settle,
  startDesk,
  type Desk,
} from './surface.fixture.ts';
import { ADD_COMPUTER, MANAGE_COMPUTERS, PLACE_LABELS, tileMenuItems } from './switch-menu.ts';

vi.mock('electron', async () => (await import('./electron.fixture.ts')).fakeElectron);

const sparks = [
  { id: ID, name: 'Studio Mac' },
  { id: OTHER_ID, name: 'Garage' },
];
const paired = { ...open, cookie: 'saved-value', sparks };

let at: Desk;
const openMenu = () => openTileMenu(at.main);
const pick = (menu: { label?: string; click?: () => void }[], label: string) =>
  menu.find((item) => item.label === label)!.click!();

beforeEach(() => {
  at = startDesk();
});

describe('the computer switcher on the tile', () => {
  it('names the address, then this computer and every saved computer with the shown one checked, Open in new window, Add and Manage', async () => {
    at.bridge.receive(paired);
    await settle();
    const menu = await openMenu();
    expect(menu.map((item) => item.label ?? item.type)).toEqual([
      HOST,
      'separator',
      'Desk Mac',
      'Studio Mac',
      'Garage',
      'separator',
      PLACE_LABELS.window,
      'separator',
      ADD_COMPUTER,
      MANAGE_COMPUTERS,
    ]);
    expect(menu[0]!.enabled).toBe(false);
    expect(menu.slice(2, 5).map((item) => item.checked)).toEqual([false, true, false]);
  });

  it('asks the API to open another computer and leaves the shown one until it does', async () => {
    at.bridge.receive(paired);
    await settle();
    pick(await openMenu(), 'Garage');
    expect(at.posted).toContainEqual({ kind: 'remote-spark:switch', id: OTHER_ID });
    expect(at.main.views).toHaveLength(3);
  });

  it('does nothing when the shown computer is chosen again', async () => {
    at.bridge.receive(paired);
    await settle();
    const before = at.posted.length;
    pick(await openMenu(), 'Studio Mac');
    expect(at.posted).toHaveLength(before);
    expect(at.main.views).toHaveLength(3);
  });

  it('replaces the shown computer when the API opens the chosen one', async () => {
    at.bridge.receive(paired);
    await settle();
    at.bridge.receive({ ...paired, id: OTHER_ID, name: 'Garage' });
    await settle();
    expect(at.main.views).toHaveLength(3);
    expect(desk.open()).toEqual([]);
  });

  it('asks the app for Other computers on Add and Manage, and leaves closing the view to that navigation', async () => {
    at.bridge.receive(paired);
    await settle();
    pick(await openMenu(), ADD_COMPUTER);
    expect(at.computers).toEqual([true]);
    expect(at.main.views).toHaveLength(3);

    pick(await openMenu(), MANAGE_COMPUTERS);
    expect(at.computers).toEqual([true, false]);
  });

  it('lists a computer under the name sent when it is opened again', async () => {
    at.bridge.receive(paired);
    await settle();
    at.bridge.receive({ ...paired, sparks: [sparks[0]!, { id: OTHER_ID, name: 'Workshop' }] });
    await settle();
    expect((await openMenu())[4]!.label).toBe('Workshop');
  });

  it('ignores a choice made after the shown computer went away', async () => {
    at.bridge.receive(paired);
    await settle();
    const menu = await openMenu();
    at.host.showThisComputer();
    const before = at.posted.length;
    pick(menu, 'Garage');
    pick(menu, ADD_COMPUTER);
    expect(at.posted).toHaveLength(before);
    expect(at.computers).toEqual([]);
  });

  it('marks a computer the watcher found offline', () => {
    const computers = {
      local: 'Desk Mac',
      current: ID,
      sparks,
      offline: (id: string) => id === OTHER_ID,
    };
    const items = tileMenuItems(
      { hostname: HOST, place: 'here', movable: true, computers },
      () => undefined,
    );
    expect(items[4]!.label).toBe('Garage (Offline)');
    expect(items[3]!.label).toBe('Studio Mac');
  });
});
