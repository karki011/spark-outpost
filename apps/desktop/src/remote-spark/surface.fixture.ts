import { expect } from 'vitest';
import { REMOTE_SPARK_PARTITION_PREFIX } from '@spark-outpost/contracts';
import { createAppLockGate, type AppLockGate } from '../app-lock-gate.ts';
import type { WorkerBridge } from '../browser/bridge.ts';
import {
  desk,
  FakeMainWindow,
  FakePower,
  type FakeView,
  type FakeWindow,
} from './electron.fixture.ts';
import { startRemoteSparkHost, type RemoteSparkHost } from './host.ts';
import { tileMenuUrl } from './strip.ts';

export const ID = '11111111-2222-4333-8444-555555555555';
export const OTHER_ID = '22222222-3333-4444-8555-666666666666';
export const HOST = 'studio.tail1234.ts.net';
export const CUSTOM = 'spark.example.com';
export const SIGN_IN =
  'https://team-1.cloudflareaccess.com/cdn-cgi/access/login/spark.example.com?kid=1';
export const open = {
  kind: 'remote-spark:open',
  id: ID,
  name: 'Studio Mac',
  hostname: HOST,
  deviceName: 'Desk Mac',
  code: null,
  cookie: null,
};

export interface Desk {
  main: FakeMainWindow;
  gate: AppLockGate;
  host: RemoteSparkHost;
  bridge: WorkerBridge;
  posted: unknown[];
  external: string[];
  computers: boolean[];
  lock(locked: boolean): void;
}

export function startDesk(): Desk {
  desk.reset();
  const main = new FakeMainWindow();
  const gate = createAppLockGate();
  const posted: unknown[] = [];
  const external: string[] = [];
  const computers: boolean[] = [];
  const host = startRemoteSparkHost({
    blockedPorts: () => new Set([32682]),
    power: new FakePower(),
    openExternal: (url) => external.push(url),
    openComputers: (add) => void computers.push(add),
    log: () => undefined,
    window: () => main as never,
    gate,
  });
  return {
    main,
    gate,
    host,
    posted,
    external,
    computers,
    bridge: host.connect({ post: (message) => posted.push(message) }),
    lock: (locked) => gate.publish({ locked, available: true, hideNotifications: true }),
  };
}

export const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

const isRemote = (view: FakeView) =>
  view.options.webPreferences.session.partition.startsWith(REMOTE_SPARK_PARTITION_PREFIX);

export const remoteView = (window: FakeWindow): FakeView => {
  const found = window.views.filter(isRemote);
  expect(found).toHaveLength(1);
  return found[0]!;
};
const localViews = (window: FakeWindow): FakeView[] => {
  const found = window.views.filter((view) => !isRemote(view));
  expect(found).toHaveLength(2);
  return found;
};
export const frameView = (window: FakeWindow): FakeView => localViews(window)[0]!;
export const tileView = (window: FakeWindow): FakeView => localViews(window)[1]!;
const lastPage = (view: FakeView) => decodeURIComponent(view.webContents.loaded.at(-1) ?? '');
export const frameHtml = (window: FakeWindow): string => lastPage(frameView(window));
export const openTileMenu = async (window: FakeWindow) => {
  const before = desk.menus.length;
  tileView(window).webContents.navigates(tileMenuUrl());
  await settle();
  expect(desk.menus).toHaveLength(before + 1);
  return desk.menus.at(-1)!;
};
export const sessionOf = (window: FakeWindow) => remoteView(window).options.webPreferences.session;
