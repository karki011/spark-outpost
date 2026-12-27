import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { macRunRefusal } from '../src/mac-control/offered.ts';
import { sparkAvailability } from '../src/spark-mcp/availability.ts';
import { sparkToolsFor } from '../src/spark-mcp/server.ts';
import { assistantRun, assistantSetup, setActs } from './ask-spark-support.ts';
import { MacHarness } from './spark-mac-support.ts';
import { toolDeps } from './spark-mcp-support.ts';

let mac: MacHarness;
let assistant: string;

const ASSISTANT = { readOnly: true, assistant: true };

beforeEach(async () => {
  mac = await MacHarness.create();
  assistant = await assistantSetup(mac.t);
});

afterEach(async () => {
  await mac.close();
});

async function ask(question: string, source = 'ui'): Promise<string> {
  const runId = await assistantRun(mac.t, assistant, question, source);
  mac.chat = { conversationId: assistant, runId };
  return runId;
}

async function switchMacControl(on: boolean): Promise<void> {
  await mac.t.db.query('UPDATE profiles SET mac_control = $2 WHERE workspace_id = $1', [
    mac.t.workspaceId,
    on,
  ]);
}

async function fromDevice(runId: string): Promise<void> {
  const device = randomUUID();
  await mac.t.db.query(
    `INSERT INTO remote_devices (id, workspace_id, name, token_hash) VALUES ($1, $2, 'Phone', $3)`,
    [device, mac.t.workspaceId, 'd'.repeat(64)],
  );
  await mac.t.db.query('UPDATE runs SET remote_device_id = $2 WHERE id = $1', [runId, device]);
}

async function offered(runId: string) {
  const scope = {
    workspaceId: mac.t.workspaceId,
    conversationId: assistant,
    runId,
    ...ASSISTANT,
  };
  const available = await sparkAvailability(toolDeps(mac.t, { mac: mac.fake }), scope);
  const names = sparkToolsFor(scope, available).map((tool) => tool.name);
  return {
    tools: names.filter((name) => name.startsWith('spark_mac')),
    refusal: await macRunRefusal(mac.t.db, scope),
    howTo: available.howTo?.mac,
  };
}

describe('when Ask Spark is offered Mac control', () => {
  it.each(['manual', 'act'] as const)(
    'offers it for a typed question on the Mac with the switch on, in %s',
    async (acts) => {
      await setActs(mac.t, acts);
      await switchMacControl(true);
      const got = await offered(await ask('Press 7 in Calculator'));
      expect(got.tools).toEqual(['spark_mac_apps', 'spark_mac_read', 'spark_mac_act']);
      expect(got.refusal).toBeNull();
    },
  );

  it('withholds it while the switch is off and says where the switch is', async () => {
    await switchMacControl(false);
    const got = await offered(await ask('Press 7 in Calculator'));
    expect(got).toMatchObject({ tools: [], refusal: 'off' });
    expect(got.howTo).toContain('Settings → Assistant → Mac control');
  });

  it('withholds it for a spoken question, even in Act', async () => {
    await setActs(mac.t, 'act');
    await switchMacControl(true);
    const got = await offered(await ask('Press 7 in Calculator', 'voice'));
    expect(got).toMatchObject({ tools: [], refusal: 'voice' });
    expect(got.howTo).toContain('never for a spoken question');
  });

  it('withholds it for a question from a paired device, even in Act', async () => {
    await setActs(mac.t, 'act');
    await switchMacControl(true);
    const runId = await ask('Press 7 in Calculator');
    await fromDevice(runId);
    const got = await offered(runId);
    expect(got).toMatchObject({ tools: [], refusal: 'remote' });
    expect(got.howTo).toContain('ask from the Mac');
  });
});

describe('the Mac control floor for Ask Spark set to Act', () => {
  beforeEach(async () => {
    await setActs(mac.t, 'act');
    await ask('Use Calculator for me');
    await mac.start({ scope: ASSISTANT });
  });

  it('asks before the first use of an app, reading included', async () => {
    const reading = mac.call('spark_mac_read', { app: 'Calculator' });
    const card = await mac.answer('confirm');
    expect(card.payload.sparkAction?.action).toBe('mac_use_app');
    expect((await reading).result.isError).not.toBe(true);
    expect(mac.fake.ops()).toContain('read');
  });

  it('presses an ordinary button at once and still asks for a send press', async () => {
    await mac.allowFirstUse();
    const pressed = await mac.call('spark_mac_act', {
      action: 'press',
      app: 'Calculator',
      ref: 'ax_3',
    });
    expect(pressed.facts.outcome).toBe('done');
    expect(await mac.cards()).toEqual(['mac_use_app']);
    const sending = mac.call('spark_mac_act', { action: 'press', app: 'Calculator', ref: 'ax_4' });
    expect((await mac.pending()).payload.sparkAction).toMatchObject({ action: 'mac_press' });
    await mac.answer('decline');
    await sending;
    expect(await mac.cards()).toEqual(['mac_use_app', 'mac_press']);
  });

  it('refuses System Settings with no card', async () => {
    const refused = await mac.call('spark_mac_read', { app: 'System Settings' });
    expect(refused.texts[0]).toContain('never controls System Settings');
    expect(await mac.cards()).toEqual([]);
  });
});
