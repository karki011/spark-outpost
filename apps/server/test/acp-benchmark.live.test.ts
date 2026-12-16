import { randomUUID } from 'node:crypto';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { it, expect } from 'vitest';
import { createAcpProvider } from '../src/agents/acp/acp-provider.ts';
import { agentDefinitions } from '../src/agents/acp/agents.ts';
import { objectFields } from '../src/agents/acp/object-fields.ts';
import type { ProviderOutput, StoredSession } from '../src/providers/provider.ts';
import { replyText } from './fake-acp-support.ts';
import { sessionOf } from './live-session-support.ts';

async function sample(id: 'claude' | 'codex', version: number, pair: number) {
  const workdir = await realpath(await mkdtemp(join(tmpdir(), 'spark-acp-bench-')));
  const provider = createAcpProvider({ definition: agentDefinitions[id] });
  const conversationId = randomUUID();
  const marker = randomUUID();
  const versions: number[] = [];
  let resume: StoredSession | null = null;
  try {
    await writeFile(join(workdir, 'marker.txt'), marker);
    for (const phase of ['cold', 'warm', 'resume']) {
      if (phase === 'resume') await provider.sessions?.closeAll();
      const outputs: ProviderOutput[] = [];
      const started = performance.now();
      const elapsed = () => Math.round(performance.now() - started);
      let first: number | undefined,
        text: number | undefined,
        promptMs: number | undefined,
        bytes = 0,
        frames = 0;
      const marks: Record<string, number> = {};
      for await (const output of provider.run({
        acpV2: version === 2,
        prompt:
          phase === 'cold'
            ? 'Use a tool to read marker.txt in the current folder. Reply with only its contents.'
            : 'Without tools, repeat the exact marker from your last reply. Nothing else.',
        history: [],
        settings: { method: 'cli', model: null, modelLabel: null, effort: 'low' },
        signal: AbortSignal.timeout(75000),
        session: { workdir, resume, freshReason: null },
        live: { conversationId },
        projectRoots: [workdir],
        clock: {
          mark(name) {
            marks[name] = elapsed();
          },
        },
        audit: {
          message(direction, message) {
            const m = objectFields(message);
            if (direction === 'to_agent' && m.method === 'session/prompt') promptMs = elapsed();
            if (direction === 'from_agent') {
              const v = objectFields(m.result).protocolVersion;
              if (typeof v === 'number') versions.push(v);
            }
            bytes += Buffer.byteLength(JSON.stringify(message));
            frames++;
          },
          stderr() {},
        },
      })) {
        if (output.kind === 'text_delta' && output.delta.trim()) text ??= elapsed();
        if ((output.kind === 'step_started' && output.tool) || text !== undefined)
          first ??= elapsed();
        outputs.push(output);
      }
      const total = elapsed();
      expect(versions).toEqual(phase === 'resume' ? [version, version] : [version]);
      expect(replyText(outputs)).toContain(marker);
      const session = sessionOf(outputs);
      expect(session).not.toBeNull();
      if (resume) expect(session?.sessionId).toBe(resume.sessionId);
      resume = session;
      expect(outputs.some((o) => o.kind === 'step_started' && o.tool)).toBe(phase === 'cold');
      expect(promptMs).toBeDefined();
      console.log(
        'ACP_SAMPLE ' +
          JSON.stringify({
            id,
            version,
            pair,
            phase,
            promptMs,
            first,
            text,
            total,
            bytes,
            frames,
            marks,
          }),
      );
    }
  } finally {
    await provider.sessions?.closeAll();
    await rm(workdir, { recursive: true, force: true });
  }
}

for (const id of ['claude', 'codex'] as const) {
  it.runIf(process.env.SPARK_ACP_BENCH === '1')(
    'benchmarks ' + id + ' ACP versions',
    async () => {
      for (let pair = 1; pair <= 4; pair++) {
        for (const version of (pair % 2 === 1) === (id === 'claude') ? [1, 2] : [2, 1])
          await sample(id, version, pair);
      }
    },
    1200000,
  );
}
