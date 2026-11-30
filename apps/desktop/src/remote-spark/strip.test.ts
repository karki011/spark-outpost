import { beforeEach, describe, expect, it, vi } from 'vitest';
import { REMOTE_SPARK_PARTITION_PREFIX } from '@spark-outpost/contracts';
import type { WorkerBridge } from '../browser/bridge.ts';
import {
  desk,
  fakeElectron,
  FakePower,
  type FakeSession,
  type FakeView,
  type FakeWindow,
} from './electron.fixture.ts';
import { startRemoteSparkHost } from './host.ts';
import {
  FRAME_WIDTH,
  framePage,
  isTileMenu,
  NOTE_HEIGHT,
  STRIP_PARTITION,
  stripLayout,
  TILE_HEIGHT,
  TILE_WIDTH,
  tileMenuUrl,
  tilePage,
} from './strip.ts';

vi.mock('electron', async () => (await import('./electron.fixture.ts')).fakeElectron);

const ID = '11111111-2222-4333-8444-555555555555';
const HOST = 'studio.tail1234.ts.net';
const open = {
  kind: 'remote-spark:open',
  id: ID,
  name: 'Studio Mac',
  hostname: HOST,
  deviceName: 'Desk Mac',
  code: null,
  cookie: null,
};

let bridge: WorkerBridge;
let external: string[];

const settle = () => new Promise<void>((resolve) => setImmediate(resolve));
const only = (): FakeWindow => {
  expect(desk.open()).toHaveLength(1);
  return desk.open()[0]!;
};
const isRemote = (view: FakeView) =>
  view.options.webPreferences.session.partition.startsWith(REMOTE_SPARK_PARTITION_PREFIX);
const remoteView = (window: FakeWindow) => window.views.find(isRemote)!;
const localViews = (window: FakeWindow) => window.views.filter((view) => !isRemote(view));
const frameView = (window: FakeWindow) => localViews(window)[0]!;
const tileView = (window: FakeWindow) => localViews(window)[1]!;
const page = (window: FakeWindow) => remoteView(window).webContents;
const sessionOf = (window: FakeWindow): FakeSession =>
  remoteView(window).options.webPreferences.session;

beforeEach(() => {
  desk.reset();
  external = [];
  const host = startRemoteSparkHost({
    blockedPorts: () => new Set([32682]),
    power: new FakePower(),
    openExternal: (url) => external.push(url),
    log: () => undefined,
  });
  bridge = host.connect({ post: () => undefined });
});

describe('the frame and tile that mark another computer', () => {
  const tileHtml = (window: FakeWindow) =>
    decodeURIComponent(tileView(window).webContents.loaded.at(-1)!);

  it('are local pages on their own session, never the remote one or the app’s', async () => {
    bridge.receive({ ...open, cookie: 'saved-value' });
    await settle();
    const window = only();
    expect(window.views).toHaveLength(3);
    expect(window.views.at(-1)).toBe(tileView(window));
    for (const view of localViews(window)) {
      const { session, ...preferences } = view.options.webPreferences;
      expect(session.partition).toBe(STRIP_PARTITION);
      expect(session).not.toBe(fakeElectron.session.defaultSession);
      expect(session).not.toBe(sessionOf(window));
      expect(preferences).toEqual({
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        devTools: false,
        javascript: false,
      });
      expect(view.webContents.loaded).toHaveLength(1);
      expect(view.webContents.loaded[0]).toMatch(/^data:text\/html/);
      expect(session.cookies.placed).toEqual([]);
      expect(session.fetched).toEqual([]);
    }
    expect(page(window).loaded).toEqual([`https://${HOST}/`]);
  });

  it('names the computer, the word Remote and its address on the tile, with no script', async () => {
    bridge.receive(open);
    await settle();
    const html = tileHtml(only());
    expect(html).toContain('<b>Studio Mac</b>');
    expect(html).toContain('Remote</i>');
    expect(html).toContain(`title="Studio Mac · ${HOST}"`);
    expect(html).toContain(`aria-label="Computers: Studio Mac, remote at ${HOST}"`);
    expect(html).toContain(`href="${tileMenuUrl()}" aria-haspopup="menu"`);
    expect(html).toContain('<span class="mark" aria-hidden="true">S</span>');
    expect(html).toContain("default-src 'none'; style-src 'unsafe-inline'");
    expect(html).toContain('prefers-color-scheme:dark');
    expect(html).toContain('prefers-contrast:more');
    expect(html).toContain('a:focus-visible{outline:');
    expect(html).not.toMatch(/<script|javascript:|\son\w+=|tabindex="-1"/i);
  });

  it('escapes the saved name', async () => {
    bridge.receive({ ...open, name: '<img src=x onerror="alert(1)"> & <script>' });
    await settle();
    const html = tileHtml(only());
    expect(html).toContain(
      '<b>&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; &lt;script&gt;</b>',
    );
    expect(html).toContain('<span class="mark" aria-hidden="true">&lt;</span>');
    expect(html).not.toMatch(/<script|<img/i);
  });

  it('go nowhere and open nothing, and their session loads only their own pages', async () => {
    bridge.receive(open);
    await settle();
    for (const view of localViews(only())) {
      expect(view.webContents.navigates(`https://${HOST}/`)).toBe(false);
      expect(view.webContents.windowOpen('https://example.com/')).toBe('deny');
      const { session } = view.options.webPreferences;
      expect(session.requestCancelled(`https://${HOST}/`, 'mainFrame')).toBe(true);
      expect(session.requestCancelled('https://example.com/pixel.png', 'image')).toBe(true);
      expect(session.requestCancelled(view.webContents.loaded[0]!, 'mainFrame')).toBe(false);
      expect(session.permissionAnswers('media')).toEqual({
        request: false,
        check: false,
        device: false,
      });
    }
    expect(external).toEqual([]);
  });

  it('frame the remote page, with the tile over its corner, all following the window’s size', async () => {
    bridge.receive(open);
    await settle();
    const window = only();
    expect(frameView(window).bounds).toEqual({ x: 0, y: 0, width: 1280, height: 860 });
    expect(tileView(window).bounds).toEqual({
      x: FRAME_WIDTH,
      y: FRAME_WIDTH,
      width: TILE_WIDTH,
      height: TILE_HEIGHT,
    });
    expect(remoteView(window).bounds).toEqual({
      x: FRAME_WIDTH,
      y: FRAME_WIDTH,
      width: 1280 - 2 * FRAME_WIDTH,
      height: 860 - 2 * FRAME_WIDTH,
    });
    window.resizeTo(900, 600);
    expect(frameView(window).bounds).toEqual({ x: 0, y: 0, width: 900, height: 600 });
    expect(remoteView(window).bounds).toEqual({
      x: FRAME_WIDTH,
      y: FRAME_WIDTH,
      width: 900 - 2 * FRAME_WIDTH,
      height: 600 - 2 * FRAME_WIDTH,
    });
    window.resizeTo(4, 4);
    expect(remoteView(window).bounds).toEqual({
      x: FRAME_WIDTH,
      y: FRAME_WIDTH,
      width: 0,
      height: 0,
    });
  });

  it('close every page with the window', async () => {
    bridge.receive(open);
    await settle();
    const window = only();
    window.destroy();
    expect(window.views.map((view) => view.webContents.closed)).toEqual([true, true, true]);
  });

  it('leave the keyboard with the remote page when the window is focused', async () => {
    bridge.receive(open);
    await settle();
    const window = only();
    window.focus();
    expect(page(window).focused).toBe(1);
    expect(tileView(window).webContents.focused).toBe(0);
    expect(frameView(window).webContents.focused).toBe(0);
  });
});

describe('the frame’s note and the tile’s link', () => {
  it('shows one escaped note in the frame, or none', () => {
    expect(decodeURIComponent(framePage(null))).not.toContain('<p>');
    expect(decodeURIComponent(framePage('Use <this> & that'))).toContain(
      '<p>Use &lt;this&gt; &amp; that</p>',
    );
    expect(decodeURIComponent(framePage(null))).not.toMatch(/<script|javascript:|\son\w+=/i);
  });

  it('reads only the tile’s own menu link', () => {
    expect(isTileMenu(tileMenuUrl())).toBe(true);
    expect(isTileMenu(`${tileMenuUrl()}?x=1`)).toBe(false);
    expect(isTileMenu('https://strip.spark-outpost.invalid/window')).toBe(false);
    expect(isTileMenu(`https://${HOST}/menu`)).toBe(false);
  });

  it('marks a computer with no name by a question mark', () => {
    expect(decodeURIComponent(tilePage('  ', HOST))).toContain('aria-hidden="true">?</span>');
  });

  it('moves the page below the note while signing in and never gives it a negative size', () => {
    const top = FRAME_WIDTH + NOTE_HEIGHT;
    expect(stripLayout(900, 600, true).remote).toEqual({
      x: FRAME_WIDTH,
      y: top,
      width: 900 - 2 * FRAME_WIDTH,
      height: 600 - top - FRAME_WIDTH,
    });
    expect(stripLayout(900, 20, true).remote.height).toBe(0);
    expect(TILE_HEIGHT).toBeGreaterThanOrEqual(44);
  });
});
