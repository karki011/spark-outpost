import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { sparkActionQuestion } from '@spark-outpost/contracts';
import { createAcpProvider } from '../src/agents/acp/acp-provider.ts';
import { agentDefinitions } from '../src/agents/acp/agents.ts';
import { assistantScope } from '../src/companion/assistant.ts';
import { startPilot } from '../src/companion/pilot.ts';
import { claimNextJob } from '../src/persistence/jobs.ts';
import { startSparkMcpHost } from '../src/spark-mcp/host.ts';
import { loadRunInput } from '../src/workflow/run-input.ts';
import { assistantSetup, setActs } from './ask-spark-support.ts';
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

async function prepare(content: string, enabled: boolean) {
  const { db, workspaceId } = mac.t;
  const deps = toolDeps(mac.t, { mac: mac.fake });
  await deps.secrets.set('jev', 'fixture');
  const jev = { db, secrets: deps.secrets, fetch: advise, baseUrl: 'https://typesafe.test' };
  mac.chat = await startPilot(
    { db, workspaceId, pilotMac: true, jev },
    { id: randomUUID(), content, ...(enabled ? { jevRouting: true as const } : {}) },
  );
  const { runId } = mac.chat;
  expect((await claimNextJob(db, 90))?.runId).toBe(runId);
  await db.query("UPDATE runs SET status='running',started_at=now() WHERE id=$1", [runId]);
  const input = await loadRunInput(db, runId);
  expect(input.prompt).toBe(content);
  const scope = { ...assistantScope(input), ...mac.chat, workspaceId, actions: mac.recorded.hooks };
  return { scope, input, deps };
}

it.each(['confirm', 'decline'] as const)(
  'requires a local %s decision even in Act for Jev-directed opens',
  async (answer) => {
    const { scope, input, deps } = await prepare('Bring Calculator to the front', true);
    expect(input.pilotRoute).toEqual({ intent: 'open_app', app: 'Calculator', source: 'jev' });
    expect(advise).toHaveBeenCalledOnce();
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
      const pending = await mac.pending();
      expect(sparkActionQuestion(pending.payload.sparkAction!)).toBe(
        'Allow Pilot to open Calculator once?',
      );
      expect(mac.fake.ops()).toEqual(['resolve']);
      await mac.answer(answer);
      expect(await result).toBe(
        answer === 'confirm' ? 'Opened Calculator.' : 'Pilot did not open Calculator.',
      );
      expect(mac.fake.ops()).toEqual(
        answer === 'confirm' ? ['resolve', 'open', 'end_run'] : ['resolve', 'end_run'],
      );
      await expect(host.openPilotApp!(scope, scope.actions.signal)).rejects.toThrow(
        answer === 'confirm' ? 'action limit' : 'Pilot access ended',
      );
      expect(mac.fake.ops().filter((x) => x === 'open')).toHaveLength(answer === 'confirm' ? 1 : 0);
    } finally {
      await host.close();
    }
  },
);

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
