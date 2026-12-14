import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { SPARK_ACTION_OPTION, type Teammate } from '@spark-outpost/contracts';
import { CREW_EDIT_REFUSALS, CREW_READ_REFUSALS } from '../src/crew/tool-offer.ts';
import { saveCardAnswering } from '../src/remote/card-answering.ts';
import { saveRemoteSwitches } from '../src/remote/store.ts';
import { crewSparksDir } from '../src/crew/folders.ts';
import { sparkFolder } from '../src/crew/spark-skills.ts';
import { decideApproval } from '../src/persistence/approvals.ts';
import { listTeammates } from '../src/persistence/teammates.ts';
import { macOnlyCard } from '@spark-outpost/contracts';
import { ASK_SPARK_REFUSALS, cardRefusal } from '../src/spark-mcp/actions/ask-spark-limits.ts';
import { EVERYTHING_AVAILABLE, sparkAvailability } from '../src/spark-mcp/availability.ts';
import { sparkToolsFor } from '../src/spark-mcp/server.ts';
import { NOTES_SKILL, useCrewTools } from './spark-crew-harness.ts';
import { cardResult, pendingCard, toolDeps } from './spark-mcp-support.ts';
import { startChat, type TestDb } from './support.ts';

const crew = useCrewTools();
const { call } = crew;
let t: TestDb;
let chat: { conversationId: string; runId: string };
let scout: Teammate;

beforeEach(() => {
  ({ t, chat, scout } = crew.state());
});

const edit = (args: Record<string, unknown>) => call('spark_crew_edit', args);
const read = (args: Record<string, unknown> = {}) => call('spark_crew', args);

async function cardCount(): Promise<number> {
  const { rows } = await t.db.query<{ count: number }>(
    `SELECT count(*)::int AS count FROM approvals WHERE kind = 'spark_action'`,
  );
  return rows[0]!.count;
}

describe('who is offered the crew tools', () => {
  const turn = () => ({
    workspaceId: t.workspaceId,
    conversationId: chat.conversationId,
    runId: chat.runId,
  });
  const offered = async (scope: Record<string, unknown> = {}) => {
    const available = await sparkAvailability(toolDeps(t), { ...turn(), ...scope });
    const names = sparkToolsFor({ ...turn(), ...scope }, available).map((tool) => tool.name);
    return {
      read: names.includes('spark_crew'),
      edit: names.includes('spark_crew_edit'),
      howTo: available.howTo?.crew_read,
    };
  };

  it('offers both to a typed chat turn on the Mac', async () => {
    expect(await offered()).toEqual({ read: true, edit: true, howTo: undefined });
  });

  it('offers a read-only turn the read tool only, and Ask Spark both', async () => {
    expect(await offered({ assistant: true, readOnly: true })).toMatchObject({
      read: true,
      edit: true,
    });
    expect(await offered({ readOnly: true })).toMatchObject({ read: true, edit: false });
    const names = sparkToolsFor({ assistant: true }, EVERYTHING_AVAILABLE).map((tool) => tool.name);
    expect(names).toContain('spark_crew');
    expect(names).toContain('spark_crew_edit');
  });

  it('offers neither to a spoken run and refuses a call anyway', async () => {
    await crew.setRun('bypassPermissions', 'voice');
    const spoken = await offered();
    expect(spoken).toMatchObject({ read: false, edit: false });
    expect(spoken.howTo).toContain('never for a spoken message');
    expect((await read()).text).toContain(CREW_READ_REFUSALS.voice);
    expect((await edit(NOTES_SKILL)).text).toContain(CREW_EDIT_REFUSALS.voice);
  });

  it('offers both to a run from a paired device, whose cards wait on the Mac', async () => {
    const device = randomUUID();
    await t.db.query(
      `INSERT INTO remote_devices (id, workspace_id, name, token_hash) VALUES ($1, $2, 'Phone', $3)`,
      [device, t.workspaceId, 'a'.repeat(64)],
    );
    await t.db.query('UPDATE runs SET remote_device_id = $2 WHERE id = $1', [chat.runId, device]);
    expect(await offered()).toMatchObject({ read: true, edit: true });
    expect((await edit(NOTES_SKILL)).facts.outcome).toBe('waiting_for_user');
    expect(macOnlyCard((await pendingCard(t)).payload)).toBe(true);
  });

  it('offers both to a run from a paired device once its cards can be answered there', async () => {
    const device = randomUUID();
    await t.db.query(
      `INSERT INTO remote_devices (id, workspace_id, name, token_hash) VALUES ($1, $2, 'Phone', $3)`,
      [device, t.workspaceId, 'b'.repeat(64)],
    );
    await t.db.query('UPDATE runs SET remote_device_id = $2 WHERE id = $1', [chat.runId, device]);
    await saveCardAnswering(t.db, t.workspaceId, { from: 'devices', macOnly: ['rules'] });
    expect(await offered()).toMatchObject({ read: true, edit: true });
    const available = await sparkAvailability(toolDeps(t), turn());
    expect(available.rules_edit).toBe(false);
    expect(available.plugins_edit).toBe(true);
    expect(available.mac).toBe(false);
  });

  it('asks in Bypass permissions for a device turn while Change settings is off', async () => {
    const device = randomUUID();
    await t.db.query(
      `INSERT INTO remote_devices (id, workspace_id, name, token_hash) VALUES ($1, $2, 'Phone', $3)`,
      [device, t.workspaceId, 'e'.repeat(64)],
    );
    await t.db.query('UPDATE runs SET remote_device_id = $2 WHERE id = $1', [chat.runId, device]);
    await crew.setRun('bypassPermissions');
    await saveRemoteSwitches(t.db, t.workspaceId, { settings: false });
    expect((await edit(NOTES_SKILL)).facts.outcome).toBe('waiting_for_user');
    expect(macOnlyCard((await pendingCard(t)).payload)).toBe(true);
    expect((await sparkFolder(crewSparksDir(), scout.id)).skills).toEqual([]);
  });

  it('follows the mode for a device turn while Change settings is on', async () => {
    const device = randomUUID();
    await t.db.query(
      `INSERT INTO remote_devices (id, workspace_id, name, token_hash) VALUES ($1, $2, 'Phone', $3)`,
      [device, t.workspaceId, 'f'.repeat(64)],
    );
    await t.db.query('UPDATE runs SET remote_device_id = $2 WHERE id = $1', [chat.runId, device]);
    await crew.setRun('bypassPermissions');
    expect((await edit(NOTES_SKILL)).facts.outcome).toBe('done');
  });

  it('offers neither to a child run or a workflow step', async () => {
    const parent = await startChat(t, 'Run the nightly workflow');
    await t.db.query(
      `UPDATE runs SET parent_run_id = $2, role = 'spark', route = $3 WHERE id = $1`,
      [chat.runId, parent.runId, JSON.stringify({ spark: { id: scout.id, step: 'look' } })],
    );
    const step = await offered();
    expect(step).toMatchObject({ read: false, edit: false });
    expect(step.howTo).toContain('workflow step');
    expect((await read()).text).toContain(CREW_READ_REFUSALS.child);
    expect((await edit(NOTES_SKILL)).text).toContain(CREW_EDIT_REFUSALS.child);
    expect(await cardCount()).toBe(0);
  });
});

async function userAsked(text: string): Promise<void> {
  await t.db.query(
    'UPDATE messages SET content = $2 WHERE id = (SELECT user_message_id FROM runs WHERE id = $1)',
    [chat.runId, text],
  );
}

describe('creating or changing a Spark itself', () => {
  it('asks in Manual and names a similar Spark', async () => {
    await userAsked('Create a Spark called Scouts');
    const result = await call('spark_create_spark', { name: 'Scouts', instructions: 'Review.' });
    expect(result.facts.outcome).toBe('waiting_for_user');
    const card = await pendingCard(t);
    expect(card.payload.sparkAction).toMatchObject({
      action: 'create_teammate',
      similar: [{ kind: 'spark', name: 'Scout', reason: 'similar_name' }],
    });
    expect(card.payload.sparkRequested).toBe(true);
    expect(macOnlyCard(card.payload)).toBe(true);
    const chatRow = { id: chat.conversationId, title: 'Chat', terminal: false };
    expect(cardRefusal(card, chatRow, null)).toBe(ASK_SPARK_REFUSALS.crew);
  });

  it('shows the instructions a change replaces', async () => {
    await userAsked('Update the Scout spark');
    const result = await call('spark_update_spark', { spark: 'Scout', instructions: 'Be kind.' });
    expect(result.facts.outcome).toBe('waiting_for_user');
    expect((await pendingCard(t)).payload.sparkAction).toMatchObject({
      action: 'update_teammate',
      instructions: 'Be kind.',
      instructionsBefore: 'Be brief.',
    });
    expect((await pendingCard(t)).payload.sparkRequested).toBe(true);
  });
});

describe('a run from a paired device once its cards can be answered there', () => {
  it('writes a Spark’s files and adds a Spark after the device allows each card', async () => {
    const device = { id: randomUUID(), name: 'Phone' };
    await t.db.query(
      `INSERT INTO remote_devices (id, workspace_id, name, token_hash) VALUES ($1, $2, $3, $4)`,
      [device.id, t.workspaceId, device.name, 'c'.repeat(64)],
    );
    await t.db.query('UPDATE runs SET remote_device_id = $2 WHERE id = $1', [
      chat.runId,
      device.id,
    ]);
    await saveCardAnswering(t.db, t.workspaceId, { from: 'devices', macOnly: [] });
    const allowFromDevice = async () => {
      const card = await pendingCard(t);
      const option = { optionId: SPARK_ACTION_OPTION.confirm, scope: 'once' as const };
      await decideApproval(t.db, t.workspaceId, card.id, option, device);
      return cardResult(t, card.id);
    };

    expect((await edit(NOTES_SKILL)).facts.outcome).toBe('waiting_for_user');
    const edited = await allowFromDevice();
    expect(edited.payload.sparkResult).toMatchObject({ state: 'done' });
    expect(edited.answeredDevice).toEqual(device);
    expect((await sparkFolder(crewSparksDir(), scout.id)).skills.map((s) => s.name)).toEqual([
      'notes',
    ]);

    await userAsked('Create a Spark called Wren');
    await call('spark_create_spark', { name: 'Wren', instructions: 'Short sentences.' });
    const created = await allowFromDevice();
    expect(created.payload.sparkResult).toMatchObject({ state: 'done' });
    expect((await listTeammates(t.db, t.workspaceId)).map((spark) => spark.name)).toContain('Wren');
  });
});
