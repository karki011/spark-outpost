import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { macOnlyCard } from '@spark-outpost/contracts';
import { allowedEarlier } from '../src/spark-mcp/tools/browser/gate.ts';
import { BrowseHarness } from './spark-browser-browse-support.ts';

const origin = 'http://localhost:8081';
const tab = 'tab1';
const click = { tab, action: 'click', ref: 'ref_1' };
let h: BrowseHarness;

beforeEach(async () => {
  h = await BrowseHarness.create();
  await h.start({ pilot: true, mode: 'bypassPermissions' });
});
afterEach(async () => {
  await h.close();
});

describe('Pilot in the Work browser', () => {
  it('asks on the Mac for each step even on localhost and never shares a grant', async () => {
    const opening = h.call('spark_browser_open', { url: 'localhost:8081/' });
    const card = await h.pending();
    expect(h.fake.ops()).toEqual([]);
    expect(card.payload.sparkAction).toMatchObject({ action: 'open_page', origin, pilot: true });
    expect(macOnlyCard(card.payload)).toBe(true);
    expect(card.options[0]?.name).toBe('Allow once');
    await h.answer('confirm');
    expect((await opening).facts.tab).toBe(tab);
    expect(h.fake.requests[0]?.chatId).toBe(h.chat.runId);
    expect(
      await allowedEarlier(h.t.db, h.chat.conversationId, {
        action: 'open_page',
        origin,
        path: '/',
      }),
    ).toBe(false);
    const reading = h.call('spark_browser_read', { tab });
    expect((await h.pending()).payload.sparkAction).toMatchObject({
      action: 'read_page',
      pilot: true,
    });
    expect(h.fake.ops()).toEqual(['open', 'page']);
    await h.answer('confirm');
    expect((await reading).texts.join(' ')).toContain('Search the docs');
    h.fake.checked = { node: 12, epoch: 1 };
    const acting = h.call('spark_browser_act', click);
    expect((await h.answer('confirm')).payload.sparkAction).toMatchObject({
      action: 'act_page',
      pilot: true,
      did: 'Click button "Search"',
    });
    const clicked = await acting;
    expect(clicked.facts.outcome).toBe('done');
    expect(clicked.facts.title).toBeUndefined();
    expect(clicked.facts.url).not.toContain('q=secret');
    expect(h.fake.ops()).toEqual(['open', 'page', 'read', 'page', 'act']);
    expect(
      (await h.t.db.query('SELECT pilot_steps FROM runs WHERE id=$1', [h.chat.runId])).rows[0]
        .pilot_steps,
    ).toBe(2);
  });
  it('stops after denial and refuses preview, file, query, key and typing paths', async () => {
    for (const args of [
      {},
      { url: 'file:///tmp/note' },
      { url: origin + '/?token=secret' },
      { url: origin, tab },
    ])
      expect((await h.call('spark_browser_open', args)).result.isError).toBe(true);
    for (const args of [
      { action: 'type', ref: 'ref_2', text: 'hi', tab },
      { action: 'key', key: 'Enter', tab },
    ])
      expect((await h.call('spark_browser_act', args)).result.isError).toBe(true);
    const opening = h.call('spark_browser_open', { url: origin });
    await h.answer('decline');
    expect((await opening).facts.outcome).toBe('declined');
    expect((await h.call('spark_browser_read', { tab })).result.isError).toBe(true);
    expect(h.fake.ops()).toEqual([]);
  });
  it('refuses user tabs, changed pages and stale controls', async () => {
    h.fake.url = origin + '/';
    h.fake.owner = 'user';
    expect((await h.call('spark_browser_read', { tab })).result.isError).toBe(true);
    h.fake.owner = 'agent';
    h.fake.checked = { node: 12, epoch: 1, refound: true };
    expect((await h.call('spark_browser_act', click)).result.isError).toBe(true);
    const reading = h.call('spark_browser_read', { tab });
    await h.pending();
    h.fake.url = origin + '/changed';
    await h.answer('confirm');
    expect((await reading).result.isError).toBe(true);
  });
});
