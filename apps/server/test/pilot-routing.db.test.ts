import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { createAcpProvider } from '../src/agents/acp/acp-provider.ts';
import { agentDefinitions } from '../src/agents/acp/agents.ts';
import { assistantScope } from '../src/companion/assistant.ts';
import { startPilot } from '../src/companion/pilot.ts';
import { claimNextJob } from '../src/persistence/jobs.ts';
import { startSparkMcpHost } from '../src/spark-mcp/host.ts';
import { watchLiveSessions } from '../src/workflow/live-sessions.ts';
import type { Provider } from '../src/providers/provider.ts';
import { loadRunInput } from '../src/workflow/run-input.ts';
import { createApp } from '../src/api/app.ts';
import { localClient, testAppOptions } from './app-support.ts';
import { assistantRun, assistantSetup, setActs } from './ask-spark-support.ts';
import { MacHarness } from './spark-mac-support.ts';
import { toolDeps } from './spark-mcp-support.ts';

let mac: MacHarness;
const advise = vi.fn(async () =>
  Response.json({
    model: 'jev-1.13.0',
    answers: {
      intent: {
        type: 'choice',
        choice: 'open_app',
        confidence: 0.99,
        probabilities: { open_app: 0.99, read_app: 0.01, other: 0 },
      },
    },
  }),
);
beforeEach(async () => {
  advise.mockClear();
  mac = await MacHarness.create();
  await assistantSetup(mac.t);
  await setActs(mac.t, 'act');
  await mac.t.db.query('UPDATE profiles SET mac_control = true WHERE workspace_id = $1', [
    mac.t.workspaceId,
  ]);
  await mac.t.db.query(
    "INSERT INTO advisor_connections(workspace_id,advisor,method,detail,verified_at) VALUES ($1,'jev','api_key','test',now())",
    [mac.t.workspaceId],
  );
});
afterEach(async () => {
  await mac.close();
});

async function prepare(content: string, enabled: boolean, ready = false) {
  const { db, workspaceId } = mac.t;
  const deps = toolDeps(mac.t, { mac: mac.fake });
  await deps.secrets.set('jev', 'fixture');
  const jev = { db, secrets: deps.secrets, fetch: advise, baseUrl: 'https://typesafe.test' };
  mac.chat = await startPilot(
    { db, workspaceId, pilotMac: true, jev },
    {
      id: randomUUID(),
      content,
      ...(ready ? { followUp: 'ready' } : {}),
      ...(enabled ? { jevRouting: true as const } : {}),
    },
  );
  const { runId } = mac.chat;
  expect((await claimNextJob(db, 90))?.runId).toBe(runId);
  await db.query("UPDATE runs SET status='running',started_at=now() WHERE id=$1", [runId]);
  const input = await loadRunInput(db, runId);
  expect(input.prompt).toBe(content);
  const scope = { ...assistantScope(input), ...mac.chat, workspaceId, actions: mac.recorded.hooks };
  return { scope, input, deps };
}

it('opens a verified named app once without an approval or CLI', async () => {
  const { scope, input, deps } = await prepare('Bring Calculator to the front', true);
  expect(input.pilotRoute).toEqual({ intent: 'open_app', app: 'Calculator', source: 'local' });
  expect(advise).not.toHaveBeenCalled();
  const host = await startSparkMcpHost(deps);
  try {
    const provider = createAcpProvider({
      definition: agentDefinitions.claude,
      sparkTools: host,
      locateCli: async () => {
        throw new Error('Unexpected CLI launch');
      },
    });
    const result = (async () => {
      let text = '';
      for await (const output of provider.run({
        prompt: input.prompt,
        settings: input.settings,
        history: [],
        projectRoots: [],
        signal: scope.actions.signal,
        sparkScope: scope,
      })) {
        if (output.kind === 'text_delta') text += output.delta;
      }
      return text;
    })();
    expect(await result).toBe('Opened Calculator.');
    expect(await mac.cards()).toEqual([]);
    expect(mac.fake.ops()).toEqual(['resolve', 'open', 'end_run']);
    await expect(host.openPilotApp!(scope, scope.actions.signal)).rejects.toThrow('action limit');
    expect(mac.fake.ops().filter((x) => x === 'open')).toHaveLength(1);
  } finally {
    await host.close();
  }
});

it('keeps a local single-app read bound to the requested app and exposes no actions', async () => {
  const { scope, input } = await prepare('Read the current result in Calculator', true);
  expect(advise).not.toHaveBeenCalled();
  expect(input.pilotRoute).toEqual({ intent: 'read_app', app: 'Calculator', source: 'local' });
  await mac.start({ scope });
  expect(await mac.toolNames()).toEqual(['spark_mac_read']);
  expect((await mac.call('spark_mac_read', { app: 'Notes' })).result.isError).toBe(true);
  expect(await mac.cards()).toEqual([]);
  const read = mac.call('spark_mac_read', { app: 'Calculator' });
  expect((await mac.answer('confirm')).payload.sparkAction).toMatchObject({
    pilotIntent: 'read_app',
  });
  expect((await read).texts.join(' ')).toContain('42');
});

it('streams each approved title before requesting the next app and stops on denial', async () => {
  const { scope, deps } = await prepare(
    'Read window titles in Calculator and Notes then Clock',
    true,
  );
  expect(advise).not.toHaveBeenCalled();
  const host = await startSparkMcpHost(deps);
  try {
    const titles = host.pilotTitles!(scope, scope.actions.signal);
    const first = titles.next();
    await mac.answer('confirm');
    expect((await first).value).toContain('Calculator — Calculator');
    expect(mac.fake.ops()).toEqual(['resolve', 'read']);
    const second = titles.next();
    await mac.answer('decline');
    expect((await second).value).toContain('Stopped');
    expect((await titles.next()).done).toBe(true);
    expect(mac.fake.ops()).toEqual(['resolve', 'read', 'resolve', 'end_run']);
  } finally {
    await host.close();
  }
});

it('hands the complete request to the assistant once when Jev fails', async () => {
  advise.mockRejectedValueOnce(new Error('offline'));
  const { input, scope } = await prepare('What does Calculator show?', true);
  expect(advise).toHaveBeenCalledOnce();
  expect(input.pilotRoute?.intent).toBe('other');
  expect(scope).toMatchObject({ routing: { decision: 'fallback', provider: expect.any(String) } });
  expect(mac.fake.ops()).toEqual([]);
});

it('leaves compound instructions intact without contacting Jev', async () => {
  const { input } = await prepare('Open Slack and message Kevin', true);
  expect(advise).not.toHaveBeenCalled();
  expect(input.pilotRoute?.intent).toBe('other');
});

it('checks Mac control before contacting Jev', async () => {
  await mac.t.db.query('UPDATE profiles SET mac_control=false WHERE workspace_id=$1', [
    mac.t.workspaceId,
  ]);
  await expect(prepare('Bring Calculator to the front', true)).rejects.toThrow(
    'Turn on Mac control',
  );
  expect(advise).not.toHaveBeenCalled();
});

it('refuses a stored target mismatch instead of widening Pilot access', async () => {
  const { scope } = await prepare('Open Calculator', false);
  await mac.t.db.query(
    `UPDATE runs SET route=jsonb_set(route,'{pilotRoute,app}','"Notes"') WHERE id=$1`,
    [scope.runId],
  );
  await expect(loadRunInput(mac.t.db, scope.runId)).rejects.toThrow('Invalid Pilot route');
});

it.each(['confirm', 'decline'] as const)(
  'checks the last local approval and fixed deadline after %s',
  async (answer) => {
    const { scope } = await prepare('Read the display in Calculator', false, true);
    await mac.start({ scope });
    const read = mac.call('spark_mac_read', { app: 'Calculator' });
    await mac.answer(answer);
    await read;
    const { db } = mac.t;
    await db.query("UPDATE runs SET status='succeeded',finished_at=now() WHERE id=$1", [
      scope.runId,
    ]);
    const next = (content: string) =>
      startPilot(
        { ...mac.t, pilotMac: true },
        { id: randomUUID(), content, followUp: scope.runId },
      );
    const question = 'Read the display in Calculator';
    await expect(next('Open Calculator')).rejects.toThrow('follow-ups ended');
    await expect(next('Read the selection in Notes')).rejects.toThrow('follow-ups ended');
    if (answer === 'decline') {
      await expect(next(question)).rejects.toThrow('follow-ups ended');
      return;
    }
    const { rows } = await db.query(
      "SELECT route->'pilotReadyUntil' AS deadline FROM runs WHERE id=$1",
      [scope.runId],
    );
    const deadline = rows[0].deadline;
    expect(deadline).toBeGreaterThan(Date.now());
    const setDeadline = (value: number) =>
      db.query(
        "UPDATE runs SET route=jsonb_set(route,'{pilotReadyUntil}',to_jsonb($2::bigint)) WHERE id=$1",
        [scope.runId, value],
      );
    await setDeadline(Date.now() - 1);
    await expect(next(question)).rejects.toThrow('follow-ups ended');
    await setDeadline(Date.now() + 180000);
    await expect(next(question)).rejects.toThrow('follow-ups ended');
    await setDeadline(deadline);
    for (const [change, restore] of [
      ['answered_device_id=gen_random_uuid()', 'answered_device_id=NULL'],
      ["decided_by='auto'", "decided_by='user'"],
      ["note='Confirmed with Voice ID'", 'note=NULL'],
      ["status='pending',decided_at=NULL", "status='allowed',decided_at=now()"],
    ]) {
      await db.query(`UPDATE approvals SET ${change} WHERE run_id=$1`, [scope.runId]);
      await expect(next(question)).rejects.toThrow('follow-ups ended');
      await db.query(`UPDATE approvals SET ${restore} WHERE run_id=$1`, [scope.runId]);
    }
    await db.query('UPDATE runs SET cancel_requested_at=now() WHERE id=$1', [scope.runId]);
    await expect(next(question)).rejects.toThrow('follow-ups ended');
    await db.query('UPDATE runs SET cancel_requested_at=NULL WHERE id=$1', [scope.runId]);
    const depsForFollow = { ...mac.t, pilotMac: true };
    const input = { id: randomUUID(), content: question, followUp: scope.runId };
    await expect(
      startPilot({ ...depsForFollow, fixedRunProvider: 'codex' }, input),
    ).rejects.toThrow('follow-ups ended');
    await expect(startPilot(depsForFollow, { ...input, jevRouting: true })).rejects.toThrow(
      'without Jev',
    );
    const follow = await next(question);
    const row = await db.query(
      "SELECT route->'pilotReadyUntil' AS deadline FROM runs WHERE id=$1",
      [follow.runId],
    );
    expect(row.rows[0].deadline).toBe(deadline);
    expect((await loadRunInput(db, follow.runId)).pilotRoute).toEqual({
      intent: 'read_app',
      app: 'Calculator',
      source: 'local',
    });
    const approveRead = async (chat: typeof follow) => {
      mac.chat = chat;
      const { runId } = chat;
      expect((await claimNextJob(db, 90))?.runId).toBe(runId);
      await db.query("UPDATE runs SET status='running',started_at=now() WHERE id=$1", [runId]);
      await mac.start({ scope: assistantScope(await loadRunInput(db, runId)) });
      const read = mac.call('spark_mac_read', { app: 'Calculator' });
      expect((await mac.answer('confirm')).runId).toBe(runId);
      expect((await read).texts.join(' ')).toContain('42');
      await db.query("UPDATE runs SET status='succeeded',finished_at=now() WHERE id=$1", [runId]);
    };
    await approveRead(follow);
    await expect(next(question)).rejects.toThrow('follow-ups ended');
    const second = await startPilot(depsForFollow, { ...input, followUp: follow.runId });
    await approveRead(second);
    const ordinary = await assistantRun(mac.t, second.conversationId, 'Hello');
    await db.query("UPDATE runs SET status='succeeded' WHERE id=$1", [ordinary]);
    await expect(
      startPilot(depsForFollow, { ...input, id: randomUUID(), followUp: second.runId }),
    ).rejects.toThrow('follow-ups ended');
  },
);

it('revokes the approved window on the server through End Pilot', async () => {
  const { scope } = await prepare('Read the display in Calculator', false, true);
  await mac.start({ scope });
  const read = mac.call('spark_mac_read', { app: 'Calculator' });
  await mac.answer('confirm');
  await read;
  const result = await mac.t.db.query(
    "UPDATE runs SET status='succeeded',finished_at=now() WHERE id=$1 RETURNING user_message_id",
    [scope.runId],
  );
  const api = localClient(
    createApp({ ...testAppOptions(mac.t, { fixedRunProvider: null }), pilotMac: true }),
  );
  const path = '/api/spark-assistant/pilot';
  const id = result.rows[0].user_message_id;
  expect((await api.send('delete', path + '/' + id)).status).toBe(200);
  const refused = await api.send('post', path, {
    id: randomUUID(),
    content: 'Read the display in Calculator',
    followUp: scope.runId,
  });
  expect(refused.status).toBe(409);
  expect(refused.body.error).toContain('follow-ups ended');
});

it('keeps the requested task but revokes follow-ups when End arrives before Start', async () => {
  const api = localClient(
    createApp({ ...testAppOptions(mac.t, { fixedRunProvider: null }), pilotMac: true }),
  );
  const path = '/api/spark-assistant/pilot';
  const id = randomUUID();
  for (let i = 0; i < 2; i++) expect((await api.send('delete', path + '/' + id)).status).toBe(200);
  const request = { id, content: 'Open Calculator', followUp: 'ready' };
  const started = await api.send('post', path, request);
  expect(started.status).toBe(200);
  expect(started.body.readyUntil).toBeUndefined();
  const { rows } = await mac.t.db.query(
    "UPDATE runs SET status='succeeded',finished_at=now() WHERE id=$1 RETURNING route",
    [started.body.runId],
  );
  expect(rows[0].route.pilotRoute.app).toBe('Calculator');
  expect(rows[0].route.pilotReadyUntil).toBeUndefined();
  const fresh = await api.send('post', path, { ...request, id: randomUUID() });
  expect(fresh.status).toBe(200);
  expect(fresh.body.readyUntil).toBeGreaterThan(Date.now());
  const next = await mac.t.db.query('SELECT route FROM runs WHERE id=$1', [fresh.body.runId]);
  expect(next.rows[0].route.pilotReadyUntil).toBeGreaterThan(Date.now());
});

it('allows a ready follow-up after a verified launch but still asks before reading', async () => {
  const { scope, deps } = await prepare('Open Calculator', false, true);
  const host = await startSparkMcpHost(deps);
  try {
    expect(await host.openPilotApp!(scope, scope.actions.signal)).toBe('Opened Calculator.');
  } finally {
    await host.close();
  }
  expect(await mac.cards()).toEqual([]);
  await mac.t.db.query("UPDATE runs SET status='succeeded',finished_at=now() WHERE id=$1", [
    scope.runId,
  ]);
  const next = await startPilot(
    { ...mac.t, pilotMac: true },
    { id: randomUUID(), content: 'Read the display in Calculator', followUp: scope.runId },
  );
  expect(next.readyUntil).toBeGreaterThan(Date.now());
  mac.chat = next;
  const { db } = mac.t;
  expect((await claimNextJob(db, 90))?.runId).toBe(next.runId);
  await db.query("UPDATE runs SET status='running',started_at=now() WHERE id=$1", [next.runId]);
  await mac.start({ scope: assistantScope(await loadRunInput(db, next.runId)) });
  const read = mac.call('spark_mac_read', { app: 'Calculator' });
  expect((await mac.answer('decline')).runId).toBe(next.runId);
  await read;
  expect(mac.fake.ops()).not.toContain('read');
});

it('keeps a clear launch card-free without contacting Jev', async () => {
  const { input, scope } = await prepare('Could you get Calculator ready for me?', true);
  expect(advise).not.toHaveBeenCalled();
  expect(input.pilotRoute).toEqual({ intent: 'open_app', app: 'Calculator', source: 'local' });
  expect(scope).toMatchObject({ routing: { decision: 'local', provider: null } });
});

it('discards an idle provider session on reset without touching a newer run', async () => {
  const { scope } = await prepare('Read the current result in Calculator', false);
  const discardPilot = vi.fn();
  const provider = {
    sessions: {
      currentPilot: () => scope.runId,
      discardPilot,
      conversations: () => [],
      waiting: () => [],
      onCycle: vi.fn(),
    },
  } as unknown as Provider;
  const watch = watchLiveSessions(mac.t.db, new Map([['claude', provider]]), vi.fn(), vi.fn());
  await watch.sweep();
  expect(discardPilot).not.toHaveBeenCalled();
  await mac.t.db.query(
    'UPDATE profiles SET assistant_history_from=clock_timestamp() WHERE workspace_id=$1',
    [mac.t.workspaceId],
  );
  await watch.sweep();
  expect(discardPilot).toHaveBeenCalledWith(scope.runId);
});
it('records the wake trigger only for explicit launch requests', async () => {
  const deps = { ...mac.t, pilotMac: true };
  const input = { id: randomUUID(), wakeLaunch: true as const };
  await expect(
    startPilot(deps, { ...input, content: 'Read the display in Calculator' }),
  ).rejects.toThrow('name the app');
  const run = await startPilot(deps, { ...input, content: 'Open Clock' });
  const { rows } = await deps.db.query(
    "SELECT route->>'pilotTrigger' AS trigger FROM runs WHERE id=$1",
    [run.runId],
  );
  expect(rows).toEqual([{ trigger: 'wake' }]);
});
