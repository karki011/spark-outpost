import { stopRun } from '../src/workflow/stop-run.ts';
import { getApproval } from '../src/persistence/approvals.ts';
import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { pilotRequestSchema } from '@spark-outpost/contracts';
import { startPilot } from '../src/companion/pilot.ts';
import { MacHostError } from '../src/mac-control/host-client.ts';
import { macRunRefusal } from '../src/mac-control/offered.ts';
import { claimNextJob } from '../src/persistence/jobs.ts';
import { asDevice } from '../src/remote/run-mark.ts';
import { toolDeps } from './spark-mcp-support.ts';
import { EVERYTHING_AVAILABLE, sparkAvailability } from '../src/spark-mcp/availability.ts';
import { sparkToolsFor } from '../src/spark-mcp/server.ts';
import { allowedApps } from '../src/spark-mcp/tools/mac/gate.ts';
import { loadRunInput } from '../src/workflow/run-input.ts';
import { assistantRun, assistantSetup, setActs } from './ask-spark-support.ts';
import { CALCULATOR, MacHarness } from './spark-mac-support.ts';

const scope = { readOnly: true, assistant: true, pilot: true };
const content = 'Open Calculator and press seven';
let mac: MacHarness;
let chat: string;

beforeEach(async () => {
  mac = await MacHarness.create();
  chat = await assistantSetup(mac.t);
  await setActs(mac.t, 'act');
  await mac.t.db.query('UPDATE profiles SET mac_control = true WHERE workspace_id = $1', [
    mac.t.workspaceId,
  ]);
});

afterEach(async () => {
  await mac.close();
});

function start(id = randomUUID()) {
  return startPilot({ ...mac.t, pilotMac: true }, { id, content });
}

async function running() {
  mac.chat = await start();
  const lease = await claimNextJob(mac.t.db, 90);
  expect(lease?.runId).toBe(mac.chat.runId);
  await mac.t.db.query("UPDATE runs SET status='running', started_at=now() WHERE id=$1", [
    mac.chat.runId,
  ]);
  await mac.start({ scope });
  return mac.chat.runId;
}

describe('one local Pilot request', () => {
  it('checks only the live Pilot grant without probing unrelated connectors', async () => {
    await running();
    const deps = toolDeps(mac.t, { mac: mac.fake });
    const context = { ...scope, ...mac.chat, workspaceId: mac.t.workspaceId };
    const probes: string[] = [];
    const guarded = new Proxy(deps, {
      get(target, key, receiver) {
        probes.push(String(key));
        return Reflect.get(target, key, receiver);
      },
    });
    const available = await sparkAvailability(guarded, context);
    expect(Object.keys(available).filter((key) => Reflect.get(available, key))).toEqual(['mac']);
    expect(new Set(probes)).toEqual(new Set(['mac', 'db', 'browser']));
    await stopRun(mac.t.db, context.runId);
    expect(Object.values(await sparkAvailability(deps, context)).some(Boolean)).toBe(false);
  });

  it('binds each draft to the approved editor and exact text, even in Act', async () => {
    const runId = await running();
    const app = 'TextEdit';
    const bundleId = 'com.apple.TextEdit';
    mac.fake.apps = [{ ...CALCULATOR, name: app, bundleId }];
    const args = { app, action: 'draft', ref: 'ax_10', text: 'One\nTwo' };
    const read = mac.call('spark_mac_read', { app });
    expect((await mac.answer('confirm')).payload.sparkAction?.action).toBe('mac_use_app');
    await read;
    for (const changes of [{ ref: 'ax_3' }, { text: 'test\u202e' }]) {
      expect((await mac.call('spark_mac_act', { ...args, ...changes })).result.isError).toBe(true);
    }
    mac.fake.targetState = 'gone';
    expect((await mac.call('spark_mac_act', args)).result.isError).toBe(true);
    mac.fake.targetState = 'alive';
    const allowed = mac.call('spark_mac_act', args);
    expect((await mac.answer('confirm')).payload.sparkAction?.action).toBe('mac_draft');
    expect((await allowed).facts.outcome).toBe('done');
    const denied = mac.call('spark_mac_act', args);
    expect((await mac.answer('decline')).payload.sparkAction).toMatchObject({
      ...args,
      action: 'mac_draft',
      window: 'Calculator',
      bundleId,
      pilot: true,
    });
    await denied;
    expect(mac.fake.requests.filter((r) => r.op === 'act')).toEqual([
      expect.objectContaining({
        runId,
        chatId: runId,
        action: 'draft',
        ref: args.ref,
        draft: { bundleId, text: args.text, windowTitle: 'Calculator' },
      }),
    ]);
    expect(JSON.stringify(mac.audited())).not.toContain('One');
  });

  it('requires a local Mac, enabled control and no concurrent task', async () => {
    expect(pilotRequestSchema.safeParse({ id: randomUUID(), content, pilot: true }).success).toBe(
      false,
    );
    await expect(startPilot(mac.t, { id: randomUUID(), content })).rejects.toThrow('on the Mac');
    await expect(asDevice(randomUUID(), () => start())).rejects.toThrow('on the Mac');
    await mac.t.db.query('UPDATE profiles SET mac_control = false');
    await expect(start()).rejects.toThrow('Mac control');
    await mac.t.db.query('UPDATE profiles SET mac_control = true');
    const tasks = await Promise.allSettled([start(), start()]);
    expect(tasks.map((task) => task.status).sort()).toEqual(['fulfilled', 'rejected']);
  });

  it('cannot upgrade a voice question, even by replaying the same ID or forging the tool scope', async () => {
    const runId = await assistantRun(mac.t, chat, content, 'voice');
    expect(await macRunRefusal(mac.t.db, { ...scope, conversationId: chat, runId })).toBe('voice');
    const { rows } = await mac.t.db.query<{ user_message_id: ReturnType<typeof randomUUID> }>(
      "UPDATE runs SET status='succeeded' WHERE id=$1 RETURNING user_message_id",
      [runId],
    );
    await expect(start(rows[0]!.user_message_id)).rejects.toThrow('fresh request');
  });

  it('offers just Mac and browser tools, asks for ordinary presses even in Act, and never shares grants', async () => {
    await mac.t.db.query(
      "INSERT INTO messages (id, conversation_id, role, content) VALUES ($1,$2,'user','Previous task')",
      [randomUUID(), chat],
    );
    const runId = await running();
    expect(await loadRunInput(mac.t.db, runId)).toMatchObject({
      pilot: true,
      assistant: true,
      prompt: content,
      history: [],
      attachments: [],
      seed: null,
      previousMessageId: null,
    });
    expect(
      sparkToolsFor({ ...scope, codeMode: true }, EVERYTHING_AVAILABLE)
        .map((t) => t.name)
        .sort(),
    ).toEqual([
      'spark_browser_act',
      'spark_browser_open',
      'spark_browser_read',
      'spark_mac_act',
      'spark_mac_apps',
      'spark_mac_read',
    ]);
    const open = mac.call('spark_mac_act', { action: 'open', app: 'Calculator' });
    const first = await mac.answer('confirm');
    expect(first.payload.sparkAction).toMatchObject({ action: 'mac_use_app', pilot: true });
    expect((await open).facts.outcome).toBe('done');
    expect(mac.fake.requests.find((r) => r.op === 'open')).toMatchObject({ activate: true });
    expect(await allowedApps(mac.t.db, chat)).toEqual([]);
    expect((await mac.call('spark_mac_read', { app: 'Calculator' })).result.isError).not.toBe(true);
    expect(mac.fake.requests.find((r) => r.op === 'read')).toMatchObject({ chatId: runId, runId });
    const press = mac.call('spark_mac_act', { action: 'press', app: 'Calculator', ref: 'ax_3' });
    expect((await mac.answer('confirm')).payload.sparkAction).toMatchObject({
      action: 'mac_press',
    });
    const result = await press;
    expect(result.facts.outcome).toBe('done');
    expect(result.texts.slice(1).join('')).toContain('42');
    expect(mac.fake.requests.at(-1)).toMatchObject({
      op: 'read',
      chatId: runId,
      runId,
      expectedBundleId: 'com.apple.calculator',
    });
    await mac.t.db.query("UPDATE runs SET status='succeeded' WHERE id=$1", [runId]);
    await running();
    const read = mac.call('spark_mac_read', { app: 'Calculator' });
    expect((await mac.answer('decline')).payload.sparkAction?.action).toBe('mac_use_app');
    await read;
    expect((await mac.call('spark_mac_apps')).result.isError).toBe(true);
  });

  it.each(['decline', 'timeout'])('releases the Pilot app claim on %s', async (outcome) => {
    if (outcome === 'timeout') mac.recorded.hooks.timeoutMs = 100;
    const runId = await running();
    const read = mac.call('spark_mac_read', { app: 'Calculator' });
    if (outcome === 'decline') await mac.answer('decline');
    expect((await read).facts.outcome).toBe(
      outcome === 'decline' ? 'declined' : 'waiting_for_user',
    );
    expect((await mac.call('spark_mac_read', { app: 'Notes' })).result.isError).toBe(true);
    expect(await mac.cards()).toEqual(['mac_use_app']);
    const { rows } = await mac.t.db.query('SELECT pilot_app FROM runs WHERE id=$1', [runId]);
    expect(rows[0].pilot_app).toBeNull();
    expect(await allowedApps(mac.t.db, chat, runId)).toEqual([]);
  });

  it('requires each app once, shares the ten-action limit across apps, and expires after ten minutes', async () => {
    const runId = await running();
    await mac.allowFirstUse();
    const other = mac.call('spark_mac_read', { app: 'Notes' });
    await mac.pending();
    const duplicate = await mac.call('spark_mac_read', { app: 'Notes' });
    expect(duplicate.result.isError).toBe(true);
    expect(mac.fake.ops().filter((op) => op === 'read')).toHaveLength(1);
    expect((await mac.answer('confirm')).payload.sparkAction).toMatchObject({
      action: 'mac_use_app',
      bundleId: 'com.apple.Notes',
      pilot: true,
    });
    expect((await other).result.isError).not.toBe(true);
    expect((await mac.call('spark_mac_read', { app: 'Calculator' })).result.isError).not.toBe(true);
    expect(await mac.cards()).toEqual(['mac_use_app', 'mac_use_app']);
    await mac.t.db.query('UPDATE runs SET pilot_steps=9 WHERE id=$1', [runId]);
    const scroll = () =>
      mac.call('spark_mac_act', { action: 'scroll', app: 'Calculator', direction: 'down' });
    const scrolled = await scroll();
    expect(scrolled.facts.outcome).toBe('done');
    expect(scrolled.texts.slice(1).join('')).toContain('42');
    expect(
      (await mac.call('spark_mac_act', { action: 'scroll', app: 'Notes', direction: 'down' }))
        .result.isError,
    ).toBe(true);
    expect(mac.fake.ops().filter((op) => op === 'act')).toHaveLength(1);
    await mac.t.db.query("UPDATE runs SET created_at=now() - interval '11 minutes' WHERE id=$1", [
      runId,
    ]);
    expect((await mac.call('spark_mac_apps')).result.isError).toBe(true);
  });

  it.each([
    ['Clock', 'com.apple.clock', 'ax_6'],
    ['Preview', 'com.apple.Preview', 'ax_8'],
  ])(
    'reads back a known %s navigation press, asks about ambiguous targets and refuses stale refs',
    async (app, bundleId, ref) => {
      await running();
      mac.fake.apps.push({ ...CALCULATOR, name: app, bundleId, pid: 703 });
      mac.fake.targetPid = 703;
      await mac.allowFirstUse(app);
      const press = (ref: string) => mac.call('spark_mac_act', { action: 'press', app, ref });
      mac.fake.readText = 'Updated window contents';
      const result = await press(ref);
      expect(result.facts.outcome).toBe('done');
      expect(result.texts.slice(1).join('')).toContain(mac.fake.readText);
      expect(await mac.cards()).toEqual(['mac_use_app']);
      mac.fake.targetState = 'refound';
      expect((await press(ref)).result.isError).toBe(true);
      mac.fake.targetState = 'alive';
      const ambiguous = press('ax_7');
      expect((await mac.answer('decline')).payload.sparkAction?.action).toBe('mac_press');
      await ambiguous;
      expect(mac.fake.ops().filter((op) => op === 'act')).toHaveLength(1);
    },
  );

  it('keeps a completed scroll when the window disappears before verification', async () => {
    await running();
    await mac.allowFirstUse();
    mac.fake.readError = new MacHostError('timeout', 'The app stopped responding.');
    const result = await mac.call('spark_mac_act', {
      action: 'scroll',
      app: 'Calculator',
      direction: 'down',
    });
    expect(result.facts.outcome).toBe('done');
    expect(result.facts.note).toContain('Do not repeat the action');
    expect(mac.fake.ops().filter((op) => op === 'act')).toHaveLength(1);
  });

  it('cancels an unanswered press when the user changes direction', async () => {
    const runId = await running();
    await mac.allowFirstUse();
    const press = mac.call('spark_mac_act', { action: 'press', app: 'Calculator', ref: 'ax_4' });
    const card = await mac.pending();
    await stopRun(mac.t.db, runId);
    expect(await getApproval(mac.t.db, card.id)).toMatchObject({
      status: 'cancelled',
      decidedBy: 'stop',
    });
    expect((await press).facts.outcome).toBe('declined');
    expect(mac.fake.ops()).not.toContain('act');
  });

  it('rechecks stop after card approval and refuses replay after lease recovery', async () => {
    const runId = await running();
    await mac.allowFirstUse();
    const press = mac.call('spark_mac_act', { action: 'press', app: 'Calculator', ref: 'ax_4' });
    await mac.pending();
    await mac.t.db.query('UPDATE runs SET cancel_requested_at=now() WHERE id=$1', [runId]);
    await mac.answer('confirm');
    expect((await press).result.isError).toBe(true);
    expect(mac.fake.ops()).not.toContain('act');
    await mac.t.db.query('UPDATE runs SET cancel_requested_at=NULL WHERE id=$1', [runId]);
    await mac.t.db.query('UPDATE jobs SET attempts=2 WHERE run_id=$1', [runId]);
    expect(await macRunRefusal(mac.t.db, { ...scope, ...mac.chat })).toBe('voice');
  });
});

it('continues across direct launches but never crosses an assistant reset or failed turn', async () => {
  const submit = (content: string) =>
    startPilot({ ...mac.t, pilotMac: true }, { id: randomUUID(), content });
  const finish = async (id: string) =>
    mac.t.db.query(
      "UPDATE runs SET status='succeeded',started_at=now(),finished_at=now() WHERE id=$1",
      [id],
    );
  const first = await submit('Check Calculator twice');
  await finish(first.runId);
  const direct = await submit('Open Clock');
  await finish(direct.runId);
  await expect(submit('Show me that same app again')).rejects.toThrow('name the app');
  const next = await submit('Check the first application');
  const load = () => loadRunInput(mac.t.db, next.runId);
  expect(await load()).toMatchObject({ pilotPrevious: first.runId, history: [] });
  await mac.t.db.query("UPDATE runs SET status='failed' WHERE id=$1", [direct.runId]);
  expect((await load()).pilotPrevious).toBeNull();
  await finish(direct.runId);
  await mac.t.db.query(
    'UPDATE profiles SET assistant_history_from=clock_timestamp() WHERE workspace_id=$1',
    [mac.t.workspaceId],
  );
  expect((await load()).pilotPrevious).toBeNull();
});
it('resolves an app reference from the approved bundle and rechecks continuity at launch', async () => {
  const first = await running();
  const open = mac.call('spark_mac_act', { action: 'open', app: 'Calculator' });
  await mac.answer('confirm');
  expect((await open).facts.outcome).toBe('done');
  await mac.t.db.query("UPDATE runs SET status='succeeded',finished_at=now() WHERE id=$1", [first]);
  const next = await startPilot(
    { ...mac.t, pilotMac: true },
    { id: randomUUID(), content: 'Please show me that same app again.' },
  );
  expect(next.routing?.decision).toBe('local');
  expect((await loadRunInput(mac.t.db, next.runId)).pilotRoute).toEqual({
    intent: 'open_app',
    source: 'local',
    app: 'Calculator',
  });
  expect(await allowedApps(mac.t.db, chat, next.runId)).toEqual([]);
  await mac.t.db.query("UPDATE runs SET finished_at=now()-interval '31 min' WHERE id=$1", [first]);
  await expect(loadRunInput(mac.t.db, next.runId)).rejects.toThrow('name the app');
});
