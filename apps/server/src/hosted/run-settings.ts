import { isAbsolute, join } from 'node:path';
import { z } from 'zod';
import { useAgentUser, type AgentUser } from './agent-user.ts';
import { prepareLayout } from './checkout/create.ts';
import { checkoutLayoutUnder, useHostedCheckouts } from './checkout/layout.ts';

const USER_NAME = /^[a-z_][a-z0-9_-]{0,31}$/;
const PATH_PART = /^[A-Za-z0-9._~-]{1,100}$/;
const HOST = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
const REPOSITORY_MAX = 20;
const URL_MAX = 300;
export const TEST_AGENT_VALUE = 'fake';

export interface HostedRepository {
  id: string;
  name: string;
  url: string;
}

export interface HostedRunSettings {
  agent: AgentUser | null;
  workDir: string | null;
  repositories: readonly HostedRepository[];
  testAgent: boolean;
}

export const hostedRunConfigShape = {
  SPARK_AGENT_USER: z.string().trim().optional(),
  SPARK_AGENT_HOME: z.string().trim().optional(),
  SPARK_WORK_DIR: z.string().trim().optional(),
  SPARK_REPOSITORIES: z.string().default(''),
  SPARK_HOSTED_TEST_AGENT: z.string().trim().optional(),
};

interface HostedRunFields {
  SPARK_DEPLOYMENT: 'local' | 'hosted';
  AGENT_RUNTIME: 'acp' | 'fake';
  SPARK_AGENT_USER?: string | undefined;
  SPARK_AGENT_HOME?: string | undefined;
  SPARK_WORK_DIR?: string | undefined;
  SPARK_REPOSITORIES: string;
  SPARK_HOSTED_TEST_AGENT?: string | undefined;
}

type Issue = { path: string; message: string };

export function repositoryOf(value: string): HostedRepository | null {
  if (value.length > URL_MAX || /\/\.{1,2}(?:\/|$)/.test(value)) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
  if (url.search || url.hash || !HOST.test(url.hostname)) return null;
  if (!/[a-z]/.test(url.hostname.split('.').at(-1) ?? '')) return null;
  const parts = url.pathname.replace(/\/$/, '').split('/').slice(1);
  if (parts.length < 1 || !parts.every((part) => PATH_PART.test(part) && !/^\.+$/.test(part))) {
    return null;
  }
  const last = parts.length - 1;
  parts[last] = parts[last]!.replace(/\.git$/, '');
  if (!parts[last] || /^\.+$/.test(parts[last]!)) return null;
  const path = parts.join('/');
  return {
    id: `${url.hostname}/${path}`,
    name: parts.slice(-2).join('/'),
    url: `https://${url.hostname}/${path}.git`,
  };
}

function entries(value: string): string[] {
  return value
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

export function repositoriesOf(value: string): HostedRepository[] | null {
  const listed = entries(value);
  if (listed.length > REPOSITORY_MAX) return null;
  const found = listed.map(repositoryOf);
  if (found.some((repository) => repository === null)) return null;
  const repositories = found as HostedRepository[];
  const ids = new Set(repositories.map((repository) => repository.id));
  return ids.size === repositories.length ? repositories : null;
}

function agentFieldsSet(config: HostedRunFields): number {
  return [config.SPARK_AGENT_USER, config.SPARK_AGENT_HOME, config.SPARK_WORK_DIR].filter(
    (value) => value !== undefined && value !== '',
  ).length;
}

export function hostedRunConfigIssues(config: HostedRunFields): Issue[] {
  const issues: Issue[] = [];
  const hosted = config.SPARK_DEPLOYMENT === 'hosted';
  const agentFields = agentFieldsSet(config);
  if (agentFields > 0 && !hosted) {
    issues.push({ path: 'SPARK_AGENT_USER', message: 'SPARK_AGENT_USER needs a hosted Spark.' });
  } else if (agentFields > 0 && agentFields < 3) {
    issues.push({
      path: 'SPARK_AGENT_USER',
      message: 'Set SPARK_AGENT_USER, SPARK_AGENT_HOME and SPARK_WORK_DIR together.',
    });
  } else if (agentFields === 3) {
    if (!USER_NAME.test(config.SPARK_AGENT_USER!)) {
      issues.push({ path: 'SPARK_AGENT_USER', message: 'SPARK_AGENT_USER is not a user name.' });
    }
    for (const path of ['SPARK_AGENT_HOME', 'SPARK_WORK_DIR'] as const) {
      if (!isAbsolute(config[path]!)) {
        issues.push({ path, message: `${path} must be an absolute path.` });
      }
    }
  }
  if (repositoriesOf(config.SPARK_REPOSITORIES) === null) {
    issues.push({
      path: 'SPARK_REPOSITORIES',
      message:
        'SPARK_REPOSITORIES takes up to 20 https git addresses with no login, port or query.',
    });
  }
  const testAgent = config.SPARK_HOSTED_TEST_AGENT;
  if (testAgent !== undefined && testAgent !== '' && testAgent !== TEST_AGENT_VALUE) {
    issues.push({
      path: 'SPARK_HOSTED_TEST_AGENT',
      message: 'SPARK_HOSTED_TEST_AGENT is malformed.',
    });
  }
  if (testAgent === TEST_AGENT_VALUE && config.AGENT_RUNTIME !== 'fake') {
    issues.push({
      path: 'SPARK_HOSTED_TEST_AGENT',
      message: 'SPARK_HOSTED_TEST_AGENT works only with AGENT_RUNTIME=fake.',
    });
  }
  if (hosted && config.AGENT_RUNTIME === 'fake' && testAgent !== TEST_AGENT_VALUE) {
    issues.push({
      path: 'AGENT_RUNTIME',
      message: 'A hosted Spark runs real agents. AGENT_RUNTIME=fake is for tests only.',
    });
  }
  return issues;
}

export function hostedRunSettingsOf(config: HostedRunFields): HostedRunSettings {
  const agentSet = agentFieldsSet(config) === 3;
  return {
    agent: agentSet ? { name: config.SPARK_AGENT_USER!, home: config.SPARK_AGENT_HOME! } : null,
    workDir: agentSet ? config.SPARK_WORK_DIR! : null,
    repositories: repositoriesOf(config.SPARK_REPOSITORIES) ?? [],
    testAgent:
      config.SPARK_HOSTED_TEST_AGENT === TEST_AGENT_VALUE && config.AGENT_RUNTIME === 'fake',
  };
}

export interface HostedRuns {
  settings: HostedRunSettings;
  workRoot: string;
  cloneRoot: string;
}

export function startHostedRuns(config: HostedRunFields, dataDir: string): HostedRuns {
  const settings = hostedRunSettingsOf(config);
  useAgentUser(settings.agent);
  const workRoot = settings.workDir ?? dataDir;
  const layout = settings.agent ? checkoutLayoutUnder(workRoot) : null;
  useHostedCheckouts(layout);
  if (layout) {
    prepareLayout(layout).catch((error: unknown) =>
      console.error('Could not prepare the folders for hosted checkouts', error),
    );
  }
  return { settings, workRoot, cloneRoot: join(workRoot, 'repos') };
}
