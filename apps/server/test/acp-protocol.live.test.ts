import { randomUUID } from 'node:crypto';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createAcpProvider } from '../src/agents/acp/acp-provider.ts';
import { agentDefinitions } from '../src/agents/acp/agents.ts';
import { objectFields } from '../src/agents/acp/object-fields.ts';
import type {
  ProtocolObserver,
  ProviderOutput,
  SteerOutcome,
  StoredSession,
} from '../src/providers/provider.ts';
import { replyText } from './fake-acp-support.ts';
import { sessionOf } from './live-session-support.ts';

describe.each(['claude', 'codex'] as const)('live %s ACP negotiation', (id) => {
  it('reads a random marker and recalls it on the same session', async () => {
    const workdir = await realpath(await mkdtemp(join(tmpdir(), 'spark-acp-live-')));
    const provider = createAcpProvider({ definition: agentDefinitions[id] });
    const conversationId = randomUUID();
    const versions: number[] = [];
    const audit: ProtocolObserver = {
      message(direction, message) {
        if (direction !== 'from_agent') return;
        const { protocolVersion } = objectFields(objectFields(message).result);
        if (typeof protocolVersion === 'number') versions.push(protocolVersion);
      },
      stderr() {},
    };

    async function send(prompt: string, resume: StoredSession | null) {
      const outputs: ProviderOutput[] = [];
      for await (const output of provider.run({
        prompt,
        history: [],
        settings: { method: 'cli', model: null, modelLabel: null, effort: 'low' },
        signal: AbortSignal.timeout(75_000),
        session: { workdir, resume, freshReason: null },
        live: { conversationId },
        projectRoots: [workdir],
        audit,
      })) {
        outputs.push(output);
      }
      return outputs;
    }

    try {
      const marker = randomUUID();
      const file = join(workdir, 'marker.txt');
      await writeFile(file, marker);
      const first = await send(
        'Use a tool to read marker.txt in the current folder. Reply with only its contents.',
        null,
      );
      expect(first.some((output) => output.kind === 'step_started')).toBe(true);
      expect(replyText(first)).toContain(marker);
      const session = sessionOf(first);
      expect(session).not.toBeNull();
      await rm(file);
      const second = await send(
        'Without using tools, repeat exactly the marker from your previous reply.',
        session,
      );
      expect(second.find((output) => output.kind === 'session')).toMatchObject({
        sessionId: session?.sessionId,
        continued: true,
        live: true,
      });
      expect(replyText(second)).toContain(marker);
      await provider.sessions?.closeAll();
      const resumed = await send('Repeat the same marker once more without tools.', session);
      expect(resumed.find((output) => output.kind === 'session')).toMatchObject({
        sessionId: session?.sessionId,
        continued: true,
      });
      expect(replyText(resumed)).toContain(marker);
      const version = process.env.SPARK_ACP_V2 === '1' ? 2 : 1;
      expect(versions).toEqual([version, version]);
      if (id === 'claude') {
        const seen = new Set<string>();
        for (const turn of [first, second, resumed]) {
          const requests = turn.filter((output) => output.kind === 'request_usage');
          expect(requests.length).toBeGreaterThan(0);
          for (const { request } of requests) {
            expect(seen.has(request.key)).toBe(false);
          }
          for (const { request } of requests) seen.add(request.key);
        }
      }
    } finally {
      console.log(id, { versions });
      await provider.sessions?.closeAll();
      await rm(workdir, { recursive: true, force: true });
    }
  });
});

describe.each(['claude', 'codex'] as const)('live %s steering', (id) => {
  it.runIf(process.env.SPARK_ACP_V2 === '1')(
    'accepts a second prompt while work is running',
    async () => {
      const provider = createAcpProvider({ definition: agentDefinitions[id] });
      const marker = randomUUID();
      let send: ((message: string) => Promise<SteerOutcome>) | undefined;
      let accepted: Promise<SteerOutcome> | undefined;
      const outputs: ProviderOutput[] = [];
      let prompts = 0;
      try {
        for await (const output of provider.run({
          prompt:
            'Write a 350 word story about a lighthouse. If interrupted follow the new instructions immediately.',
          settings: { method: 'cli', model: null, modelLabel: null, effort: 'low' },
          signal: AbortSignal.timeout(100_000),
          history: [],
          steering: {
            attach(fn) {
              send = fn;
              return () => {
                send = undefined;
              };
            },
          },
          audit: {
            message(direction, message) {
              if (direction === 'to_agent' && objectFields(message).method === 'session/prompt')
                prompts++;
              if (
                direction === 'from_agent' &&
                objectFields(objectFields(objectFields(message).params).update).state ===
                  'running' &&
                send &&
                !accepted
              ) {
                const steer = send;
                accepted = Promise.resolve().then(() =>
                  steer('Change of plan. Reply with just ' + marker),
                );
              }
            },
            stderr() {},
          },
        }))
          outputs.push(output);
        expect(await accepted).toBe(true);
        expect(prompts).toBe(2);
        expect(replyText(outputs)).toContain(marker);
      } finally {
        await provider.sessions?.closeAll();
      }
    },
  );
});
