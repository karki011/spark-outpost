import { beforeEach, describe, expect, it, vi } from 'vitest';
import { desk } from './electron.fixture.ts';
import { stripActionUrl } from './strip.ts';
import { ID, open, OTHER_ID, settle, startDesk, stripView, type Desk } from './surface.fixture.ts';
import { ADD_COMPUTER, MANAGE_COMPUTERS, switchMenuItems } from './switch-menu.ts';

vi.mock('electron', async () => (await import('./electron.fixture.ts')).fakeElectron);

const sparks = [
  { id: ID, name: 'Studio Mac' },
  { id: OTHER_ID, name: 'Garage' },
];
const paired = { ...open, cookie: 'saved-value', sparks };

let at: Desk;
const openMenu = async () => {
  stripView(at.main).webContents.navigates(stripActionUrl('switch'));
  await settle();
  expect(desk.menus).toHaveLength(1);
  return desk.menus[0]!;
};

beforeEach(() => {
  at = startDesk();
});

describe('the computer switcher on the strip', () => {
  it('lists this computer, every saved computer with the shown one checked, then Add and Manage', async () => {
    at.bridge.receive(paired);
    await settle();
    const menu = await openMenu();
    expect(menu.map((item) => item.label ?? item.type)).toEqual([
      'Desk Mac',
      'Studio Mac',
      'Garage',
      'separator',
      ADD_COMPUTER,
      MANAGE_COMPUTERS,
    ]);
    expect(menu.map((item) => item.checked ?? null)).toEqual([
      false,
      true,
      false,
      null,
      null,
      null,
    ]);
  });

  it('asks the API to open another computer and leaves the shown one until it does', async () => {
    at.bridge.receive(paired);
    await settle();
    (await openMenu())[2]!.click!();
    expect(at.posted).toContainEqual({ kind: 'remote-spark:switch', id: OTHER_ID });
    expect(at.main.views).toHaveLength(2);
  });

  it('does nothing when the shown computer is chosen again', async () => {
    at.bridge.receive(paired);
    await settle();
    const before = at.posted.length;
    (await openMenu())[1]!.click!();
    expect(at.posted).toHaveLength(before);
    expect(at.main.views).toHaveLength(2);
  });

  it('replaces the shown computer when the API opens the chosen one', async () => {
    at.bridge.receive(paired);
    await settle();
    at.bridge.receive({ ...paired, id: OTHER_ID, name: 'Garage' });
    await settle();
    expect(at.main.views).toHaveLength(2);
    expect(desk.open()).toEqual([]);
  });

  it('asks the app for Other computers on Add and Manage, and leaves closing the view to that navigation', async () => {
    at.bridge.receive(paired);
    await settle();
    (await openMenu())[4]!.click!();
    expect(at.computers).toEqual([true]);
    expect(at.main.views).toHaveLength(2);

    desk.menus.length = 0;
    (await openMenu())[5]!.click!();
    expect(at.computers).toEqual([true, false]);
  });

  it('lists a computer under the name sent when it is opened again', async () => {
    at.bridge.receive(paired);
    await settle();
    at.bridge.receive({ ...paired, sparks: [sparks[0]!, { id: OTHER_ID, name: 'Workshop' }] });
    await settle();
    expect((await openMenu())[2]!.label).toBe('Workshop');
  });

  it('ignores a choice made after the shown computer went away', async () => {
    at.bridge.receive(paired);
    await settle();
    const menu = await openMenu();
    at.host.showThisComputer();
    const before = at.posted.length;
    menu[2]!.click!();
    menu[4]!.click!();
    expect(at.posted).toHaveLength(before);
    expect(at.computers).toEqual([]);
  });

  it('marks a computer the watcher found offline', () => {
    const items = switchMenuItems(
      { local: 'Desk Mac', current: ID, sparks, offline: (id) => id === OTHER_ID },
      () => undefined,
    );
    expect(items[2]!.label).toBe('Garage (Offline)');
    expect(items[1]!.label).toBe('Studio Mac');
  });
});
