import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { net, type FakeContents } from './electron.fixture.ts';
import { BrowserPanes } from './panes.ts';
import { loadRecentOrigins, type RecentOrigins } from './recent-origins.ts';

vi.mock('electron', async () => (await import('./electron-ipc.fixture.ts')).fakeElectronWithIpc);
vi.mock('./cdp.ts', () => ({
  attachCdp: (contents: FakeContents) => contents.cdp,
}));

const CHAT_X = '11111111-2222-4333-8444-555555555555';
const CHAT_Y = '22222222-3333-4444-8555-666666666666';
const PROJECT = '33333333-4444-4555-8666-777777777777';
const DEV_SERVER = 'http://localhost:5173/';
const home = { projectId: PROJECT, roots: [] };

let folder = '';

function makePanes(origins: RecentOrigins) {
  return new BrowserPanes({
    window: () => null,
    blockedPorts: () => new Set(),
    stateChanged: () => undefined,
    snapshot: () => undefined,
    localOriginSeen: (chatId, origin) => origins.note(chatId, origin),
    contextMenu: () => undefined,
    addShortcut: () => undefined,
    paneShortcut: () => undefined,
    found: () => undefined,
    log: () => undefined,
  });
}

async function load(panes: BrowserPanes, chatId: string, owner: 'user' | 'agent', url: string) {
  const runId = owner === 'agent' ? 'run' : null;
  const tab = panes.createTab(chatId, { owner, runId, url }, home)!;
  await tab.wake();
  (tab.contents() as unknown as FakeContents).emit('did-navigate', {}, url, 200);
}

beforeEach(async () => {
  net.reset();
  folder = await mkdtemp(path.join(tmpdir(), 'recent-origins-'));
});

afterEach(() => rm(folder, { recursive: true, force: true }));

describe('the local page a fresh pane opens with', () => {
  it('is the one the chat itself loaded, never one another chat in the project loaded', async () => {
    const origins = await loadRecentOrigins(folder, () => undefined);
    const panes = makePanes(origins);
    panes.touch(CHAT_Y, home);
    await load(panes, CHAT_X, 'agent', DEV_SERVER);
    expect(origins.get(CHAT_X)).toBe('http://localhost:5173');
    expect(origins.get(CHAT_Y)).toBeNull();
    expect(origins.get(PROJECT)).toBeNull();
  });

  it('is kept for the chat across a restart', async () => {
    const origins = await loadRecentOrigins(folder, () => undefined);
    await load(makePanes(origins), CHAT_X, 'user', DEV_SERVER);
    await vi.waitFor(async () => {
      const reloaded = await loadRecentOrigins(folder, () => undefined);
      expect(reloaded.get(CHAT_X)).toBe('http://localhost:5173');
    });
  });

  it('is not a page outside this computer', async () => {
    const origins = await loadRecentOrigins(folder, () => undefined);
    await load(makePanes(origins), CHAT_X, 'user', 'https://docs.example.com/guide');
    expect(origins.get(CHAT_X)).toBeNull();
  });
});
