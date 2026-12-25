import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createAcpProvider } from '../src/agents/acp/acp-provider.ts';
import { agentDefinitions } from '../src/agents/acp/agents.ts';
import { chooseFound } from '../src/memory/camp/briefing.ts';
import { verifyCamp } from '../src/memory/camp/verify.ts';
import { sparkSession } from '../src/workflow/turn-facts.ts';
import { withChatPrompt } from '../src/workflow/chat-turn-prompt.ts';
import {
  chatTurnInput,
  createTestDb,
  dropSpareSchemas,
  ensureWorkerDatabase,
  startChat,
} from './support.ts';

beforeAll(ensureWorkerDatabase);
afterAll(dropSpareSchemas);

it.each(['claude', 'codex'] as const)('live %s sees only approved camp facts', async (id) => {
  const t = await createTestDb();
  const root = await mkdtemp(join(tmpdir(), 'lesson-live-'));
  try {
    const project = randomUUID();
    const prompt =
      'Using only what the user saved for this camp, which package manager is specified for dependencies? Reply with its name alone or UNKNOWN if no such fact was provided. Do not use tools or inspect any files.';
    const { conversationId } = await startChat(t, prompt);
    await writeFile(join(root, 'package.json'), JSON.stringify({ packageManager: 'bun@1.2.0' }));
    await t.db.query(
      "INSERT INTO projects(id,workspace_id,name,root_path) VALUES ($1,$2,'Demo',$3)",
      [project, t.workspaceId, root],
    );
    await t.db.query(
      'INSERT INTO conversation_projects(conversation_id,project_id,position) VALUES ($1,$2,0)',
      [conversationId, project],
    );
    const input = {
      ...chatTurnInput(t, conversationId, null),
      provider: id,
      projectRoots: [root],
      userRequest: prompt,
      prompt,
    };
    const ask = async (approved: boolean) => {
      const provider = createAcpProvider({ definition: agentDefinitions[id] });
      const deps = await withChatPrompt({ db: t.db, providers: new Map([[id, provider]]) }, input);
      const spark = await sparkSession(t.db, input);
      let text = '';
      for await (const output of deps.providers.get(id)!.run({
        prompt,
        spark,
        history: [],
        settings: {
          method: 'cli',
          model: id === 'codex' ? (process.env.SPARK_CAMP_CODEX_MODEL ?? null) : null,
          modelLabel: null,
          effort: 'low',
        },
        signal: AbortSignal.timeout(70000),
      })) {
        if (output.kind === 'text_delta') text += output.delta;
        if (output.kind === 'step_started') expect(output.tool).not.toBe(true);
      }
      const receipt = deps.memoryDelivery?.();
      expect(receipt?.projectId).toBe(project);
      expect(receipt?.campKinds).toEqual(approved ? ['manager'] : []);
      expect(receipt?.camp).toBe(approved ? 1 : 0);
      expect((receipt?.chars ?? 0) > 0).toBe(approved);
      return text.trim().toLowerCase();
    };
    const off = await ask(false);
    const [fact] = await verifyCamp(root);
    const camp = { id: project, name: 'Demo', root_path: root };
    await chooseFound(t.db, t.workspaceId, camp, {
      action: 'add',
      kind: fact!.kind,
      fingerprint: fact!.fingerprint,
    });
    const on = await ask(true);
    expect({ off, on }).toEqual({ off: 'unknown', on: 'bun' });
  } finally {
    await t.cleanup();
    await rm(root, { recursive: true, force: true });
  }
});
