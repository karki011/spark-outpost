import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ModePosture } from '@spark-outpost/contracts';
import { createAcpProvider } from '../src/agents/acp/acp-provider.ts';
import { primaryOnlyNote } from '../src/agents/acp/folder-notes.ts';
import { agentDefinitions } from '../src/agents/acp/agents.ts';
import { decide, NO_RUN_RULES, type ApprovalRequest } from '../src/approvals/decide.ts';
import { diskFiles } from '../src/approvals/file-lister.ts';
import { withPrefetchedFiles } from '../src/approvals/prefetched-files.ts';
import { toNativePath } from '../src/approvals/gate-path.ts';
import type { GateAnswer, PermissionGate, ProviderOutput } from '../src/providers/provider.ts';
import { FAKE_ACP_LAUNCH as launch, replyText } from './fake-acp-support.ts';

const codex = createAcpProvider({
  definition: agentDefinitions.codex,
  launch,
  cancelGraceMs: 2_000,
});

let root: string;
let other: string;

beforeAll(async () => {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'spark-codex-do-')));
  root = join(base, 'app');
  other = join(base, 'lib');
  await mkdir(root);
  await mkdir(other);
  await writeFile(join(other, 'x.txt'), 'sample');
  await writeFile(join(root, 'README.md'), '# app\n');
  await writeFile(join(root, '.env'), 'TOKEN=abc');
});

afterAll(async () => {
  await rm(join(root, '..'), { recursive: true, force: true });
});

interface Reviewed {
  request: ApprovalRequest;
  verdict: string;
}

function levelGate(level: ModePosture, userAllows = true) {
  const reviewed: Reviewed[] = [];
  const pick = (request: ApprovalRequest, allowed: boolean): GateAnswer => {
    const kind = allowed ? 'allow_once' : 'reject_once';
    const option = request.options.find((candidate) => candidate.kind === kind)!;
    return {
      outcome: 'selected',
      optionId: option.optionId,
      allowed,
      note: `${kind} ${request.title}`,
    };
  };
  const stub: PermissionGate = {
    review: async (request) => {
      const decision = await withPrefetchedFiles(
        diskFiles,
        (files) => decide(level, request, NO_RUN_RULES, [], { files }),
        { verdict: 'ask', reason: null },
      );
      reviewed.push({ request, verdict: decision.verdict });
      if (decision.verdict === 'allow') return pick(request, true);
      if (decision.verdict === 'reject') return pick(request, false);
      return pick(request, userAllows);
    },
  };
  return { stub, reviewed };
}

async function run(prompt: string, approvals: PermissionGate, projectRoots = [root]) {
  const outputs: ProviderOutput[] = [];
  let error: unknown = null;
  try {
    for await (const output of codex.run({
      prompt,
      history: [],
      settings: { method: 'cli', model: null, modelLabel: null, effort: null },
      projectRoots,
      signal: new AbortController().signal,
      mode: 'do',
      approvals,
    })) {
      outputs.push(output);
    }
  } catch (caught) {
    error = caught;
  }
  const text = replyText(outputs);
  const steps = outputs.flatMap((output) => (output.kind === 'step_started' ? [output.name] : []));
  const settings = outputs.find((output) => output.kind === 'session_settings');
  const toolSteps = outputs.filter((output) => output.kind === 'step_started' && output.tool);
  const tokens = outputs.find((output) => output.kind === 'tokens');
  return { text, steps, error, settings, toolSteps: toolSteps.length, tokens };
}

const SCRIPT =
  '#codex ls -la;;cat README.md;;patch notes.txt;;echo hi > shell.txt;;cat .env;;pnpm add left-pad';

describe('Codex Do through the fake agent', { timeout: 20_000 }, () => {
  it('switches to the ask-every-action mode before prompting', async () => {
    const { stub } = levelGate('asks');
    const result = await run('#codex ls', stub);
    expect(result.error).toBeNull();
    expect(result.settings).toMatchObject({ mode: 'ask-every-action' });
  });

  it.each([
    ['asks', ['allow', 'allow', 'ask', 'ask', 'allow', 'ask']],
    ['edits', ['allow', 'allow', 'allow', 'ask', 'allow', 'ask']],
    ['full_access', ['allow', 'allow', 'allow', 'allow', 'allow', 'allow']],
  ] as const)(
    'sends every action to the gate in a mode with the %s posture',
    async (level, verdicts) => {
      const { stub, reviewed } = levelGate(level);
      const result = await run(SCRIPT, stub);
      expect(result.error).toBeNull();
      expect(reviewed.map((entry) => entry.verdict)).toEqual(verdicts);
      expect(reviewed.map((entry) => entry.request.kind)).toEqual([
        'execute',
        'execute',
        'edit',
        'execute',
        'execute',
        'execute',
      ]);
      expect(result.text).toContain('[ls -la=allow_once]');
      expect(result.text).toContain('[pnpm add left-pad=allow_once]');
    },
  );

  it('counts each approved action once toward the tool-call count', async () => {
    const { stub, reviewed } = levelGate('asks');
    const result = await run(SCRIPT, stub);
    expect(reviewed).toHaveLength(6);
    expect(result.toolSteps).toBe(6);
    expect(result.steps.filter((step) => step.startsWith('allow_once'))).toHaveLength(6);
  });

  it('counts cached input as input, as Codex reports it apart', async () => {
    const { stub } = levelGate('asks');
    const result = await run('#codex ls', stub);
    expect(result.tokens).toMatchObject({ tokens: { input: 220, cachedRead: 100, output: 60 } });
  });

  it('declines with the option that lets Codex continue', async () => {
    const { stub, reviewed } = levelGate('asks', false);
    const result = await run('#codex echo hi > a.txt;;patch b.txt;;make build', stub);
    expect(result.error).toBeNull();
    expect(reviewed).toHaveLength(3);
    expect(result.text).toContain('[echo hi > a.txt=decline]');
    expect(result.text).toContain('[patch b.txt=decline]');
    expect(result.text).toContain('[make build=decline]');
  });

  it.skipIf(process.platform === 'win32')(
    'asks for a sibling symlink pointing to a secret',
    async () => {
      await symlink(join(root, '.env'), join(other, 'notes.txt'));
      const { stub, reviewed } = levelGate('asks', false);
      await run('#codex cat ../lib/notes.txt', stub);
      expect(reviewed.map((entry) => entry.verdict)).toEqual(['ask']);
    },
  );

  it('opens only the primary repo, reads sibling files and asks before editing them', async () => {
    const { stub, reviewed } = levelGate('asks');
    const result = await run('#codex ls;;cat ../lib/x.txt;;patch ../lib/x.txt', stub, [
      root,
      other,
    ]);
    expect(result.steps).toContain(primaryOnlyNote(agentDefinitions.codex, root));
    expect(reviewed[0]!.request.roots.map((entry) => toNativePath(entry.path))).toEqual([root]);
    expect(reviewed.map((entry) => entry.verdict)).toEqual(['allow', 'allow', 'ask']);
  });
});
