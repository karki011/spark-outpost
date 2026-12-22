import {
  customAgentReady,
  type AgentInstallReason,
  type AgentInstallStep,
  type CustomAgent,
  type CustomAgentTest,
} from '@spark-outpost/contracts';
import type { AgentLaunch } from '../../agents/acp/agents.ts';
import {
  advanceAgentInstall,
  failAgentInstall,
  saveInstallProgress,
  type StoredInstall,
} from '../../persistence/agent-installs.ts';
import { getCustomAgent } from '../../persistence/custom-agents.ts';
import type { Db } from '../../persistence/db.ts';
import { newId } from '../../persistence/ids.ts';
import {
  commitAgentInstall,
  listRegistryAgents,
  type RegistryInstalledAgent,
} from '../../persistence/registry-agents.ts';
import type { SecretStore } from '../../setup/secrets.ts';
import { splitAgentEnv, type SplitEnv } from '../env.ts';
import { customAgentLaunch } from '../launch.ts';
import { readAgentSecrets, saveAgentSecrets } from '../secrets.ts';
import { withoutAuthEnv } from '../sign-in.ts';
import { testRecord, type AgentTestOutcome } from '../test-agent.ts';
import { AgentInstallError, type InstallEngine, type PlacedAgent } from './engine-types.ts';
import { mergeUpdatedEnv } from './merge-env.ts';
import type { DownloadPlan, InstallPlan, PackagePlan } from './plan-schema.ts';

export const PACKAGE_TEST_TIMEOUT_MS = 180_000;
const SAVE_EVERY_MS = 500;
const MESSAGE_MAX = 2000;

export type TestInstalledAgent = (
  name: string,
  launch: AgentLaunch,
  options: { signal: AbortSignal; timeoutMs?: number },
) => Promise<AgentTestOutcome>;

export interface RunnerDeps {
  db: Db;
  workspaceId: string;
  secrets: SecretStore;
  engine: InstallEngine;
  test: TestInstalledAgent;
}

interface Program {
  command: string;
  args: string[];
  folder: string | null;
  signingTeam: string | null;
}

interface Attempt {
  deps: RunnerDeps;
  stored: StoredInstall;
  signal: AbortSignal;
  step: AgentInstallStep;
}

class Stopped extends Error {}

interface ProgressSaver {
  report(receivedBytes: number, totalBytes: number | null): void;
  finish(): Promise<void>;
}

function progressSaver(
  save: (receivedBytes: number, totalBytes: number | null) => Promise<unknown>,
  now: () => number = Date.now,
): ProgressSaver {
  let latest: { received: number; total: number | null } | null = null;
  let saving: Promise<void> | null = null;
  let savedAt = Number.NEGATIVE_INFINITY;

  const saveLatest = async () => {
    if (!latest) return;
    const { received, total } = latest;
    latest = null;
    savedAt = now();
    await save(received, total).catch(() => undefined);
  };

  return {
    report(received, total) {
      latest = { received, total: total && total > 0 ? total : null };
      if (saving || now() - savedAt < SAVE_EVERY_MS) return;
      saving = saveLatest().finally(() => {
        saving = null;
      });
    },
    async finish() {
      await saving;
      await saveLatest();
    },
  };
}

async function advance(
  attempt: Attempt,
  to: Exclude<AgentInstallStep, 'starting'>,
  folder: string | null = null,
): Promise<void> {
  const { deps, stored, signal } = attempt;
  signal.throwIfAborted();
  if (!(await advanceAgentInstall(deps.db, stored.install.id, to, folder))) throw new Stopped();
  attempt.step = to;
}

async function placeDownload(attempt: Attempt, plan: DownloadPlan): Promise<PlacedAgent> {
  const { deps, stored, signal } = attempt;
  const { db, engine } = deps;
  const installId = stored.install.id;
  const job = { installId, plan, signal };
  await advance(attempt, 'downloading');
  const progress = progressSaver((received, total) =>
    saveInstallProgress(db, installId, received, total),
  );
  try {
    await engine.download(job, progress.report);
  } finally {
    await progress.finish();
  }
  await advance(attempt, 'checking');
  await engine.verify(job);
  await advance(attempt, 'unpacking', engine.folderFor(plan));
  return engine.place(job);
}

function packageProgram(plan: PackagePlan): Program {
  const args = plan.method === 'npx' ? ['-y', plan.package] : [plan.package];
  return { command: plan.method, args: [...args, ...plan.args], folder: null, signingTeam: null };
}

async function programOf(attempt: Attempt, plan: InstallPlan): Promise<Program> {
  if (plan.method !== 'download') return packageProgram(plan);
  const { command, folder, signingTeam } = await placeDownload(attempt, plan);
  return { command, args: plan.args, folder, signingTeam };
}

interface Environment {
  split: SplitEnv;
  saved: Record<string, string>;
}

async function environmentFor(
  secrets: SecretStore,
  plan: InstallPlan,
  current: RegistryInstalledAgent | null,
): Promise<Environment> {
  if (!current) return { split: splitAgentEnv(plan.env, {}), saved: {} };
  const { agent } = current;
  const saved = agent.secretEnvKeys.length > 0 ? await readAgentSecrets(secrets, agent.id) : {};
  const merged = mergeUpdatedEnv({
    before: current.plan.env,
    after: plan.env,
    current: { ...agent.env, ...saved },
  });
  return { split: splitAgentEnv(merged, {}), saved };
}

function sameValues(a: Readonly<Record<string, string>>, b: Readonly<Record<string, string>>) {
  const names = Object.keys(a);
  return names.length === Object.keys(b).length && names.every((name) => a[name] === b[name]);
}

async function withSavedSecrets(
  { db, workspaceId, secrets }: RunnerDeps,
  { agentId, newAgentId }: { agentId: string | null; newAgentId: string },
  { split, saved }: Environment,
  commit: () => Promise<CustomAgent | null>,
): Promise<CustomAgent | null> {
  if (sameValues(split.secrets, saved)) return commit();
  const id = agentId ?? newAgentId;
  await saveAgentSecrets(secrets, id, { ...saved, ...split.secrets });
  let agent: CustomAgent | null = null;
  try {
    agent = await commit();
    return agent;
  } finally {
    if (agent) await saveAgentSecrets(secrets, id, split.secrets);
    else if (!(await getCustomAgent(db, workspaceId, id))) await saveAgentSecrets(secrets, id, {});
    else if (agentId) await saveAgentSecrets(secrets, id, saved);
  }
}

function passes(outcome: AgentTestOutcome, attempt: Attempt, current: CustomAgent | null): boolean {
  if (attempt.stored.install.kind !== 'update' || outcome.problem === null) return true;
  return outcome.problem === 'needs_sign_in' && !(current && customAgentReady(current));
}

async function fail(
  { deps, stored, step }: Attempt,
  reason: AgentInstallReason,
  message: string,
  test: CustomAgentTest | null = null,
): Promise<void> {
  const failure = { step, reason, message: message.slice(0, MESSAGE_MAX) };
  await failAgentInstall(deps.db, stored.install.id, failure, test);
}

function programMissing({ name, method }: PackagePlan): string {
  const source = method === 'npx' ? 'Node.js' : 'uv';
  return `Spark couldn’t find ${method}, which ${name} needs. Install ${source}, then try again.`;
}

function hasDefaults(agent: CustomAgent | null): boolean {
  return Boolean(agent && (agent.defaults.model || agent.defaults.mode || agent.defaults.effort));
}

async function install(attempt: Attempt): Promise<void> {
  const { deps, stored, signal } = attempt;
  const { db, workspaceId, secrets } = deps;
  const { plan } = stored;
  const { id, agentId } = stored.install;
  const program = await programOf(attempt, plan);
  await advance(attempt, 'testing');
  const current = agentId
    ? ((await listRegistryAgents(db, workspaceId)).find(({ agent }) => agent.id === agentId) ??
      null)
    : null;
  if (agentId && !current) throw new Stopped();
  const environment = await environmentFor(secrets, plan, current);
  const { split } = environment;
  const secretEnvKeys = Object.keys(split.secrets);
  const launch = customAgentLaunch(
    {
      source: 'registry',
      installFolder: program.folder,
      command: program.command,
      args: program.args,
      env: split.env,
      secretEnvKeys,
      trustProjectFolders: current?.agent.trustProjectFolders ?? true,
    },
    split.secrets,
  );
  const name = current?.agent.name ?? plan.name;
  const outcome = await deps.test(name, launch, {
    signal,
    ...(plan.method === 'download' ? {} : { timeoutMs: PACKAGE_TEST_TIMEOUT_MS }),
  });
  signal.throwIfAborted();
  const test = testRecord(outcome, 'registry');
  if (plan.method !== 'download' && outcome.problem === 'not_found') {
    await fail(attempt, 'program_missing', programMissing(plan), test);
    return;
  }
  if (!passes(outcome, attempt, current?.agent ?? null)) {
    const kept = `${name} ${current?.plan.version} stays in use.`;
    const message = `${name} ${plan.version} did not pass its test. ${kept} ${test.message}`;
    await fail(attempt, 'test_failed', message, test);
    return;
  }
  const probe = outcome.probe ? withoutAuthEnv(outcome.probe) : null;
  const defaults = probe && !hasDefaults(current?.agent ?? null) ? probe.current : null;
  const newAgentId = newId();
  await withSavedSecrets(deps, { agentId, newAgentId }, environment, () =>
    commitAgentInstall(db, id, {
      newAgentId,
      command: program.command,
      args: program.args,
      env: split.env,
      secretEnvKeys,
      installFolder: program.folder,
      signingTeam: program.signingTeam,
      probe,
      defaults,
      test,
    }),
  );
}

export async function runAgentInstall(
  deps: RunnerDeps,
  stored: StoredInstall,
  signal: AbortSignal,
): Promise<void> {
  const attempt: Attempt = { deps, stored, signal, step: 'starting' };
  try {
    await install(attempt);
  } catch (error) {
    if (signal.aborted || error instanceof Stopped) return;
    if (error instanceof AgentInstallError) {
      await fail(attempt, error.reason, error.message);
      return;
    }
    console.error(`Could not install ${stored.plan.name}`, error);
    await fail(attempt, 'unexpected', 'Spark hit an unexpected error. Try again.');
  } finally {
    if (stored.plan.method === 'download') await deps.engine.discard(stored.install.id);
  }
}
