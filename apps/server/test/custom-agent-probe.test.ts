import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testCustomAgent } from '../src/custom-agents/test-agent.ts';
import { childEnvironment } from '../src/setup/environment.ts';

const FIXTURE = join(import.meta.dirname, 'fake-custom-agent.ts');
const env = childEnvironment(process.env);
let dir: string;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'spark-agent-probe-'));
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

const fixture = (extra: Record<string, string> = {}) => ({
  command: process.execPath,
  args: [FIXTURE],
  env: extra,
});

describe('testing a custom agent', () => {
  it('records models, efforts, modes, current values and sign-in methods', async () => {
    const outcome = await testCustomAgent('Kiro', fixture(), { env });

    expect(outcome.problem).toBeNull();
    expect(outcome.probe).toMatchObject({
      models: [{ id: 'small' }, { id: 'large' }],
      efforts: [{ id: 'low' }, { id: 'medium' }, { id: 'high' }],
      auth: [
        { id: 'login', type: 'terminal' },
        { id: 'agent-login', type: 'agent' },
      ],
      current: { model: 'small', effort: 'medium' },
    });
    expect(outcome.probe?.modes.map((mode) => mode.id)).toContain('build');
  });

  it('offers no effort the agent did not label as one, as its turns do', async () => {
    const outcome = await testCustomAgent('Kiro', fixture({ FAKE_CUSTOM_STYLE: 'bare' }), { env });

    expect(outcome.problem).toBeNull();
    expect(outcome.probe?.efforts).toEqual([]);
    expect(outcome.probe?.current.effort).toBeNull();
    expect(outcome.probe?.models.map((model) => model.id)).toEqual(['small', 'large']);
  });

  it('says the agent needs sign-in and keeps its sign-in methods', async () => {
    const outcome = await testCustomAgent('Kiro', fixture({ FAKE_CUSTOM_SIGNED_OUT: '1' }), {
      env,
    });

    expect(outcome.problem).toBe('needs_sign_in');
    expect(outcome.probe?.auth.map((method) => method.id)).toEqual(['login', 'agent-login']);
  });

  it('says when the command is not found', async () => {
    const outcome = await testCustomAgent(
      'Kiro',
      { command: join(dir, 'missing'), args: [] },
      { env },
    );

    expect(outcome.problem).toBe('not_found');
  });

  it('says when the file is not a program', async () => {
    const file = join(dir, 'plain');
    await writeFile(file, 'text');
    await chmod(file, 0o644);

    const outcome = await testCustomAgent('Kiro', { command: file, args: [] }, { env });

    expect(outcome.problem).toBe('cannot_run');
  });

  it('says when a program starts but does not speak ACP', async () => {
    const outcome = await testCustomAgent(
      'Kiro',
      { command: process.execPath, args: ['-e', 'process.exit(0)'] },
      { env, timeoutMs: 5_000 },
    );

    expect(outcome.problem).toBe('not_acp');
    expect(outcome.message).toContain('acp');
  });
});
