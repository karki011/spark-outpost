import { stopRun } from '../src/workflow/stop-run.ts';
import { getApproval } from '../src/persistence/approvals.ts';
import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { pilotRequestSchema } from '@spark-outpost/contracts';
import { startPilot } from '../src/companion/pilot.ts';
import { macRunRefusal } from '../src/mac-control/offered.ts';
import { claimNextJob } from '../src/persistence/jobs.ts';
import { asDevice } from '../src/remote/run-mark.ts';
import { EVERYTHING_AVAILABLE } from '../src/spark-mcp/availability.ts';
import { sparkToolsFor } from '../src/spark-mcp/server.ts';
import { allowedApps } from '../src/spark-mcp/tools/mac/gate.ts';
import { loadRunInput } from '../src/workflow/run-input.ts';
import { assistantRun, assistantSetup, setActs } from './ask-spark-support.ts';
import { MacHarness } from './spark-mac-support.ts';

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

  it('offers just Mac tools, asks for ordinary presses even in Act, and never shares grants', async () => {
    const runId = await running();
    expect(await loadRunInput(mac.t.db, runId)).toMatchObject({
      pilot: true,
      assistant: true,
      prompt: content,
      history: [],
    });
    expect(
      sparkToolsFor({ ...scope, codeMode: true }, EVERYTHING_AVAILABLE).map((t) => t.name),
    ).toEqual(['spark_mac_apps', 'spark_mac_read', 'spark_mac_act']);
    const open = mac.call('spark_mac_act', { action: 'open', app: 'Calculator' });
    const first = await mac.answer('confirm');
    expect(first.payload.sparkAction).toMatchObject({ action: 'mac_use_app', pilot: true });
    expect((await open).facts.outcome).toBe('done');
    expect(await allowedApps(mac.t.db, chat)).toEqual([]);
    expect((await mac.call('spark_mac_read', { app: 'Calculator' })).result.isError).not.toBe(true);
    expect(mac.fake.requests.find((r) => r.op === 'read')).toMatchObject({ chatId: runId, runId });
    const press = mac.call('spark_mac_act', { action: 'press', app: 'Calculator', ref: 'ax_3' });
    expect((await mac.answer('confirm')).payload.sparkAction).toMatchObject({
      action: 'mac_press',
    });
    expect((await press).facts.outcome).toBe('done');
    await mac.t.db.query("UPDATE runs SET status='succeeded' WHERE id=$1", [runId]);
    await running();
    const read = mac.call('spark_mac_read', { app: 'Calculator' });
    expect((await mac.answer('decline')).payload.sparkAction?.action).toBe('mac_use_app');
    await read;
    expect((await mac.call('spark_mac_apps')).result.isError).toBe(true);
  });

  it('limits access to one app, ten actions and ten minutes', async () => {
    const runId = await running();
    await mac.allowFirstUse();
    const other = await mac.call('spark_mac_read', { app: 'Notes' });
    expect(other.result.isError).toBe(true);
    expect(mac.fake.ops().filter((op) => op === 'read')).toHaveLength(1);
    await mac.t.db.query('UPDATE runs SET pilot_steps=9 WHERE id=$1', [runId]);
    const scroll = () =>
      mac.call('spark_mac_act', { action: 'scroll', app: 'Calculator', direction: 'down' });
    expect((await scroll()).facts.outcome).toBe('done');
    expect((await scroll()).result.isError).toBe(true);
    expect(mac.fake.ops().filter((op) => op === 'act')).toHaveLength(1);
    await mac.t.db.query("UPDATE runs SET created_at=now() - interval '11 minutes' WHERE id=$1", [
      runId,
    ]);
    expect((await mac.call('spark_mac_apps')).result.isError).toBe(true);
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
