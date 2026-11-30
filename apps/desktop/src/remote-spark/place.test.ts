import { beforeEach, describe, expect, it, vi } from 'vitest';
import { REMOTE_DEVICE_COOKIE, REMOTE_SPARK_PARTITION_PREFIX } from '@spark-outpost/contracts';
import { desk } from './electron.fixture.ts';
import { FRAME_WIDTH, STRIP_PARTITION, TILE_HEIGHT, TILE_WIDTH } from './strip.ts';
import { PLACE_LABELS } from './switch-menu.ts';
import {
  HOST,
  ID,
  open,
  OTHER_ID,
  remoteView,
  sessionOf,
  settle,
  startDesk,
  frameView,
  openTileMenu,
  tileView,
  type Desk,
} from './surface.fixture.ts';

vi.mock('electron', async () => (await import('./electron.fixture.ts')).fakeElectron);

let at: Desk;
const labels = (menu: { label?: string; type?: string }[]) =>
  menu.map((item) => item.label ?? item.type);
const choose = (menu: { label?: string; click?: () => void }[], label: string) => {
  const item = menu.find((entry) => entry.label === label);
  expect(item).toBeDefined();
  item!.click!();
};

beforeEach(() => {
  at = startDesk();
});

describe('showing another computer in the main window', () => {
  it('adds the strip and the sealed page to the main window and opens no other window', async () => {
    at.bridge.receive(open);
    await settle();
    expect(desk.open()).toEqual([]);
    expect(at.main.views).toHaveLength(3);
    const { session, ...preferences } = remoteView(at.main).options.webPreferences;
    expect(session.partition).toBe(`${REMOTE_SPARK_PARTITION_PREFIX}${ID}`);
    expect(preferences).toEqual({
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      devTools: false,
    });
    expect(frameView(at.main).options.webPreferences.session.partition).toBe(STRIP_PARTITION);
    expect(tileView(at.main).options.webPreferences.session.partition).toBe(STRIP_PARTITION);
    expect(at.main.views.at(-1)).toBe(tileView(at.main));
    expect(remoteView(at.main).webContents.loaded).toEqual([
      `https://${HOST}/#name=Desk%20Mac&kind=spark`,
    ]);
    expect(remoteView(at.main).webContents.focused).toBe(1);
  });

  it('frames the remote page, keeps the tile over its top-left corner, and follows the window’s size', async () => {
    at.bridge.receive(open);
    await settle();
    expect(frameView(at.main).bounds).toEqual({ x: 0, y: 0, width: 1440, height: 900 });
    expect(tileView(at.main).bounds).toEqual({
      x: FRAME_WIDTH,
      y: FRAME_WIDTH,
      width: TILE_WIDTH,
      height: TILE_HEIGHT,
    });
    expect(remoteView(at.main).bounds).toEqual({
      x: FRAME_WIDTH,
      y: FRAME_WIDTH,
      width: 1440 - 2 * FRAME_WIDTH,
      height: 900 - 2 * FRAME_WIDTH,
    });
    at.main.resizeTo(1000, 700);
    expect(remoteView(at.main).bounds).toEqual({
      x: FRAME_WIDTH,
      y: FRAME_WIDTH,
      width: 1000 - 2 * FRAME_WIDTH,
      height: 700 - 2 * FRAME_WIDTH,
    });
  });

  it('keeps every guard of the separate window', async () => {
    at.bridge.receive(open);
    await settle();
    const session = sessionOf(at.main);
    expect(session.requestCancelled('http://127.0.0.1:32682/api/health')).toBe(true);
    expect(session.requestCancelled('https://example.com/', 'mainFrame')).toBe(true);
    expect(session.downloadCancelled()).toBe(true);
    expect(session.permissionAnswers('media')).toEqual({
      request: false,
      check: false,
      device: false,
    });
    expect(remoteView(at.main).webContents.navigates('https://example.com/docs')).toBe(false);
    expect(at.external).toEqual(['https://example.com/docs']);
    session.cookies.hostSets(REMOTE_DEVICE_COOKIE, HOST, 'first');
    expect(at.posted).toEqual([
      { kind: 'remote-spark:cookie', id: ID, hostname: HOST, value: 'first' },
    ]);
  });

  it('focuses the one already shown, and replaces it when another is opened in place', async () => {
    at.bridge.receive(open);
    await settle();
    const first = remoteView(at.main);
    at.bridge.receive(open);
    await settle();
    expect(remoteView(at.main)).toBe(first);
    expect(at.main.focused).toBe(1);

    at.bridge.receive({ ...open, id: OTHER_ID, hostname: 'laptop.tail1234.ts.net' });
    await settle();
    expect(at.main.views).toHaveLength(3);
    expect(first.webContents.closed).toBe(true);
    expect(sessionOf(at.main).partition).toBe(`${REMOTE_SPARK_PARTITION_PREFIX}${OTHER_ID}`);
  });

  it('goes with the main window when it closes, and opens in a window without one', async () => {
    at.bridge.receive(open);
    await settle();
    const views = [...at.main.views];
    at.main.destroy();
    expect(views.map((view) => view.webContents.closed)).toEqual([true, true, true]);
    at.bridge.receive(open);
    await settle();
    expect(desk.open()).toHaveLength(1);
  });

  it('is removed with no session end when the app quits', async () => {
    at.bridge.receive(open);
    await settle();
    const session = sessionOf(at.main);
    at.host.dispose();
    expect(at.main.views).toEqual([]);
    expect(session.ended).toEqual([]);
    expect(session.cleared).toBe(0);
  });
});

describe('moving another computer between the main window and its own', () => {
  it('moves to a window when asked to open there, keeping the session', async () => {
    at.bridge.receive({ ...open, cookie: 'saved-value' });
    await settle();
    const session = sessionOf(at.main);
    at.bridge.receive({ ...open, cookie: 'saved-value', place: 'window' });
    await settle();
    expect(at.main.views).toEqual([]);
    expect(desk.open()).toHaveLength(1);
    expect(sessionOf(desk.open()[0]!)).toBe(session);
    expect(session.ended).toEqual([]);
    expect(session.cleared).toBe(0);
    expect(session.cookies.removed).toEqual([]);
    expect(at.posted).toEqual([]);

    at.bridge.receive({ ...open, cookie: 'saved-value' });
    await settle();
    expect(desk.open()).toEqual([]);
    expect(at.main.views).toHaveLength(3);
  });

  it('offers only the switcher until the computer is paired, so a waiting pairing is never dropped', async () => {
    at.bridge.receive(open);
    await settle();
    expect(labels(await openTileMenu(at.main))).not.toContain(PLACE_LABELS.window);
    expect(desk.open()).toEqual([]);
    expect(at.main.views).toHaveLength(3);

    sessionOf(at.main).cookies.hostSets(REMOTE_DEVICE_COOKIE, HOST, 'paired');
    await settle();
    expect(labels(await openTileMenu(at.main))).toContain(PLACE_LABELS.window);
  });

  it('offers the switcher and Open in new window in place, and only Show in main window in a window', async () => {
    at.bridge.receive({ ...open, cookie: 'saved-value' });
    await settle();
    const here = await openTileMenu(at.main);
    expect(labels(here)).toContain('Desk Mac');
    expect(labels(here)).not.toContain(PLACE_LABELS.here);

    choose(here, PLACE_LABELS.window);
    await settle();
    expect(at.main.views).toEqual([]);
    const window = desk.open()[0]!;
    const there = await openTileMenu(window);
    expect(labels(there)).toEqual([HOST, 'separator', PLACE_LABELS.here]);

    expect(tileView(window).webContents.windowOpen('https://example.com/')).toBe('deny');
    choose(there, PLACE_LABELS.here);
    await settle();
    expect(desk.open()).toEqual([]);
    expect(at.main.views).toHaveLength(3);
  });

  it('carries a sign-in made since it opened, and not the used pairing code', async () => {
    at.bridge.receive({ ...open, code: 'ABCD-1234' });
    await settle();
    sessionOf(at.main).cookies.hostSets(REMOTE_DEVICE_COOKIE, HOST, 'paired');
    choose(await openTileMenu(at.main), PLACE_LABELS.window);
    await settle();
    const window = desk.open()[0]!;
    expect(remoteView(window).webContents.loaded).toEqual([`https://${HOST}/`]);
    expect(sessionOf(window).cookies.placed.map((cookie) => cookie.value)).toEqual(['paired']);
  });

  it('uses a sign-in made while the menu was open', async () => {
    at.bridge.receive({ ...open, code: 'ABCD-1234' });
    await settle();
    sessionOf(at.main).cookies.hostSets(REMOTE_DEVICE_COOKIE, HOST, 'first');
    const menu = await openTileMenu(at.main);
    sessionOf(at.main).cookies.hostSets(REMOTE_DEVICE_COOKIE, HOST, 'second');
    choose(menu, PLACE_LABELS.window);
    await settle();
    const window = desk.open()[0]!;
    expect(remoteView(window).webContents.loaded).toEqual([`https://${HOST}/`]);
    expect(sessionOf(window).cookies.placed.map((cookie) => cookie.value)).toEqual(['second']);
  });

  it('stays above a Browser pane view added to the main window later', async () => {
    at.bridge.receive(open);
    await settle();
    const shown = [...at.main.views];
    const pane = { name: 'pane' } as never;
    at.main.contentView.addChildView(pane);
    at.host.keepOnTop();
    expect(at.main.views).toEqual([pane, ...shown]);
  });

  it('returns to this computer when the app opens one of its own screens', async () => {
    at.bridge.receive({ ...open, cookie: 'saved-value' });
    at.bridge.receive({ ...open, id: OTHER_ID, place: 'window', cookie: 'other-value' });
    await settle();
    const session = sessionOf(at.main);
    at.host.showThisComputer();
    expect(at.main.views).toEqual([]);
    expect(desk.open()).toHaveLength(1);
    expect(session.ended).toEqual([]);
    expect(session.cleared).toBe(0);
  });

  it('goes back to this computer without ending the session or the saved sign-in', async () => {
    at.bridge.receive({ ...open, cookie: 'saved-value' });
    await settle();
    const session = sessionOf(at.main);
    const page = remoteView(at.main).webContents;
    choose(await openTileMenu(at.main), 'Desk Mac');
    expect(at.main.views).toEqual([]);
    expect(desk.open()).toEqual([]);
    expect(page.closed).toBe(true);
    expect(at.main.webContents.focused).toBe(1);
    expect(session.ended).toEqual([]);
    expect(session.cleared).toBe(0);
    expect(session.cookies.removed).toEqual([]);
    expect(at.posted).toEqual([]);

    at.bridge.receive({ ...open, cookie: 'saved-value' });
    await settle();
    expect(at.main.views).toHaveLength(3);
  });

  it('opens no menu for any address but the tile’s own, and the frame does nothing', async () => {
    at.bridge.receive({ ...open, place: 'window' });
    await settle();
    const window = desk.open()[0]!;
    expect(tileView(window).webContents.navigates(`https://${HOST}/`)).toBe(false);
    expect(
      tileView(window).webContents.navigates('https://strip.spark-outpost.invalid/window'),
    ).toBe(false);
    expect(
      frameView(window).webContents.navigates('https://strip.spark-outpost.invalid/menu'),
    ).toBe(false);
    await settle();
    expect(desk.open()).toEqual([window]);
    expect(desk.menus).toEqual([]);
    expect(at.main.views).toEqual([]);
    expect(at.external).toEqual([]);
  });
});

describe('another computer in the main window and the privacy screen', () => {
  it('hides both views while locked and shows them again on unlock', async () => {
    at.bridge.receive(open);
    await settle();
    at.lock(true);
    expect(at.main.views.map((view) => view.visible)).toEqual([false, false, false]);
    expect(at.main.webContents.focused).toBe(1);
    at.lock(false);
    expect(at.main.views.map((view) => view.visible)).toEqual([true, true, true]);
  });

  it('opens hidden while locked', async () => {
    at.lock(true);
    at.bridge.receive(open);
    await settle();
    expect(at.main.views.map((view) => view.visible)).toEqual([false, false, false]);
    expect(remoteView(at.main).webContents.focused).toBe(0);
    at.bridge.receive(open);
    expect(at.main.views.map((view) => view.visible)).toEqual([false, false, false]);
  });
});
