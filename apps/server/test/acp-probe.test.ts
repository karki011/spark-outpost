import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { agentDefinitions, type AgentDefinition } from '../src/agents/acp/agents.ts';
import { probeCapabilities, type ProbeOptions } from '../src/agents/acp/probe.ts';
import { ProviderError } from '../src/providers/provider.ts';
import { childEnvironment } from '../src/setup/environment.ts';
import { FAKE_ACP_LAUNCH as launch } from './fake-acp-support.ts';

const definition: AgentDefinition = { ...agentDefinitions.codex, name: 'Fake' };
const probe = (env: Record<string, string> = {}, options: ProbeOptions = {}) =>
  probeCapabilities(definition, {
    launch,
    env: { ...childEnvironment(process.env), ...env },
    ...options,
  });

describe('capability probe against a fake agent', { timeout: 20_000 }, () => {
  it('reads models and efforts from the config options', async () => {
    const report = await probe();
    expect(report.models.map((model) => model.id)).toEqual(['fast-1', 'smart-2']);
    expect(report.efforts.map((effort) => effort.id)).toEqual(['low', 'medium', 'high']);
  });

  it('reads legacy models without sending our own option ids to the agent', async () => {
    const report = await probe({ FAKE_ACP_LEGACY: '1' });
    expect(report.models.map((model) => model.id)).toEqual(['fast-1', 'smart-2']);
    expect(report.efforts).toEqual([]);
  });

  it.each([
    ['answers', {}],
    ['never answers', { FAKE_ACP_DELETE: 'hang' }],
  ])('deletes its session and still reports when the delete %s', async (_name, extra) => {
    const log = join(mkdtempSync(join(tmpdir(), 'acp-probe-')), 'methods.log');
    const started = Date.now();
    const report = await probe({
      FAKE_ACP_SESSION_CAPABILITIES: JSON.stringify({ delete: {} }),
      FAKE_ACP_METHOD_LOG: log,
      ...extra,
    });
    expect(report.models.map((model) => model.id)).toEqual(['fast-1', 'smart-2']);
    expect(readFileSync(log, 'utf8')).toContain('session/delete fake-session');
    expect(Date.now() - started).toBeLessThan(10_000);
  });

  it('does not delete when the agent does not offer it', async () => {
    const log = join(mkdtempSync(join(tmpdir(), 'acp-probe-')), 'methods.log');
    await probe({ FAKE_ACP_METHOD_LOG: log });
    expect(readFileSync(log, 'utf8')).not.toContain('session/delete');
  });

  it('refuses an agent that answers with another protocol version', async () => {
    const error = await probe({ FAKE_ACP_PROTOCOL_VERSION: '2' }).catch(
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(ProviderError);
    expect((error as Error).message).toBe('Fake speaks ACP version 2, but Spark Outpost needs 1.');
  });

  it('reports whether the model it starts on offers the agent’s fast option', async () => {
    const claudeLike: AgentDefinition = { ...definition, id: 'claude' };
    const env = { ...childEnvironment(process.env), FAKE_ACP_FAST: '1' };
    const report = await probeCapabilities(claudeLike, { launch, env });
    expect(report.fast).toEqual([{ model: report.defaultModel, offered: true }]);
    expect(report.options?.map((option) => option.id)).not.toContain('fast');
    expect((await probe({ FAKE_ACP_FAST: '1' })).fast).toEqual([
      { model: report.defaultModel, offered: false },
    ]);
  });
});

describe('capability probe of an agent that offers session/options', { timeout: 30_000 }, () => {
  const offers = { FAKE_ACP_SESSION_CAPABILITIES: JSON.stringify({ options: {}, delete: {} }) };
  async function probed(env: Record<string, string>, options: ProbeOptions = {}) {
    const log = join(mkdtempSync(join(tmpdir(), 'acp-probe-')), 'methods.log');
    const report = await probe({ FAKE_ACP_METHOD_LOG: log, ...env }, options);
    const methods = readFileSync(log, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => line.slice(line.indexOf(' ') + 1));
    return { report, methods };
  }
  const withSession = () =>
    probed({ FAKE_ACP_SESSION_CAPABILITIES: JSON.stringify({ delete: {} }) });

  it('reads the options without creating a session', async () => {
    const { report, methods } = await probed(offers);
    expect(methods).toEqual(['initialize', 'session/options']);
    expect(report).toEqual((await withSession()).report);
    expect(report.models.map((model) => model.id)).toEqual(['fast-1', 'smart-2']);
    expect(report.efforts.map((effort) => effort.id)).toEqual(['low', 'medium', 'high']);
    expect(report.modes?.length).toBeGreaterThan(0);
  });

  it('creates and deletes a session as before for an agent that does not offer it', async () => {
    const { methods } = await withSession();
    expect(methods).toEqual(['initialize', 'session/new', 'session/delete fake-session']);
  });

  it.each([
    ['refuses the request', 'fail'],
    ['answers with options Spark cannot read', 'malformed'],
    ['reports no effort levels, which a session has to visit', 'no-efforts'],
  ])('falls back to a session when the agent %s', async (_name, behaviour) => {
    const { report, methods } = await probed({ ...offers, FAKE_ACP_OPTIONS: behaviour });
    expect(methods).toEqual([
      'initialize',
      'session/options',
      'session/new',
      'session/delete fake-session',
    ]);
    expect(report).toEqual((await withSession()).report);
  });

  it('stops waiting for an agent that never answers, and falls back to a session', async () => {
    const started = Date.now();
    const { report, methods } = await probed(
      { ...offers, FAKE_ACP_OPTIONS: 'hang' },
      { optionsWaitMs: 300 },
    );
    expect(methods.slice(0, 3)).toEqual(['initialize', 'session/options', 'session/new']);
    expect(report).toEqual((await withSession()).report);
    expect(Date.now() - started).toBeLessThan(10_000);
  });

  it('creates a session anyway for a caller that has to know one can be created', async () => {
    const { report, methods } = await probed(offers, { opensSession: true });
    expect(methods).toEqual(['initialize', 'session/new', 'session/delete fake-session']);
    expect(report).toEqual((await withSession()).report);
  });

  it('falls back to a session for an agent whose models are in the legacy fields', async () => {
    const legacy = { ...offers, FAKE_ACP_LEGACY: '1' };
    const { report, methods } = await probed(legacy);
    expect(methods.slice(0, 3)).toEqual(['initialize', 'session/options', 'session/new']);
    expect(report.models.map((model) => model.id)).toEqual(['fast-1', 'smart-2']);
  });

  it('reports the fast option the same way with and without a session', async () => {
    const claudeLike: AgentDefinition = { ...definition, id: 'claude' };
    const read = (capabilities: object) =>
      probeCapabilities(claudeLike, {
        launch,
        env: {
          ...childEnvironment(process.env),
          FAKE_ACP_FAST: '1',
          FAKE_ACP_SESSION_CAPABILITIES: JSON.stringify(capabilities),
        },
      });
    const unopened = await read({ options: {} });
    expect(unopened.fast).toEqual([{ model: unopened.defaultModel, offered: true }]);
    expect(unopened).toEqual(await read({}));
  });
});
