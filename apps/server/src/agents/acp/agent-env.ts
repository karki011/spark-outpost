import { isGatedProvider } from '@spark-outpost/contracts';
import { ProviderError } from '../../providers/provider.ts';
import { inheritedEnvironment } from './inherited-env.ts';
import { childEnvironment } from '../../setup/environment.ts';
import type { SecretStore } from '../../setup/secrets.ts';
import type { AgentDefinition } from './agents.ts';
import { codexUserMcpNames, disabledCodexServers } from './codex-mcp.ts';
import type { SparkFloor } from '../../spark-rules/floor-flags.ts';
import type { CodexRepoOptions } from './repo-session.ts';
import { withBackgroundedCommands } from './claude-env.ts';
import { withBackgroundSubagents } from './subagent-env.ts';
import { agentUser } from '../../hosted/agent-user.ts';
import { hostedAgentEnvironment, isHostedProvider } from '../../hosted/claude-account.ts';

function withHiddenServers(env: Record<string, string>, names: readonly string[]) {
  if (names.length === 0) return env;
  const config = JSON.parse(env.CODEX_CONFIG ?? '{}') as Record<string, unknown>;
  return {
    ...env,
    CODEX_CONFIG: JSON.stringify({ ...config, mcp_servers: disabledCodexServers(names) }),
  };
}

export type LoginShellEnv = () => Promise<Record<string, string> | null>;

export interface AgentEnvironmentOptions {
  definition: AgentDefinition;
  env?: Record<string, string> | undefined;
  loginEnv?: LoginShellEnv | undefined;
  secrets?: Pick<SecretStore, 'get'> | undefined;
  codexProfiles?: boolean | undefined;
  floor?: SparkFloor | undefined;
  codexGitWrites?: Record<string, string> | undefined;
}

export const NO_PUSH_URL = 'spark-outpost-no-push:///';

export function withGitConfig(
  env: Record<string, string>,
  key: string,
  value: string,
): Record<string, string> {
  const index = Number.parseInt(env.GIT_CONFIG_COUNT ?? '0', 10) || 0;
  return {
    ...env,
    GIT_CONFIG_COUNT: String(index + 1),
    [`GIT_CONFIG_KEY_${index}`]: key,
    [`GIT_CONFIG_VALUE_${index}`]: value,
  };
}

function withoutPushing(env: Record<string, string>): Record<string, string> {
  return withGitConfig(env, `url.${NO_PUSH_URL}.pushInsteadOf`, '');
}

const NOT_FROM_LOGIN = new Set([
  ...['CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'NODE_OPTIONS', 'GH_HOST', 'GH_REPO'],
  ...['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR', 'GIT_OBJECT_DIRECTORY'],
  ...['GIT_CONFIG_COUNT', 'GIT_CONFIG_PARAMETERS', 'GIT_CONFIG_GLOBAL', 'GIT_CONFIG_SYSTEM'],
]);
const GIT_CONFIG_ENTRY = /^GIT_CONFIG_(?:KEY|VALUE)_\d+$/;

function fromLogin(name: string): boolean {
  return !NOT_FROM_LOGIN.has(name) && !GIT_CONFIG_ENTRY.test(name);
}

export function withLoginShell(
  own: Record<string, string>,
  login: Record<string, string> | null,
): Record<string, string> {
  if (!login) return own;
  const filled = Object.entries(childEnvironment(login)).filter(([name]) => fromLogin(name));
  return { ...Object.fromEntries(filled), ...own };
}

export async function processEnvironment(
  options: Pick<AgentEnvironmentOptions, 'env' | 'loginEnv'>,
): Promise<Record<string, string>> {
  if (options.env) return options.env;
  const login = (await options.loginEnv?.().catch(() => null)) ?? null;
  return withLoginShell(childEnvironment(process.env), login);
}

async function baseEnvironment(
  options: AgentEnvironmentOptions,
  home: string,
  browsing: boolean,
  repo: CodexRepoOptions | null,
): Promise<Record<string, string>> {
  const { definition } = options;
  if (definition.inheritsOnlyEnvironment || !isGatedProvider(definition.id)) {
    return inheritedEnvironment(await processEnvironment(options));
  }
  const hosted = agentUser() !== null && isHostedProvider(definition.id);
  if (definition.keyEnvironment && !hosted) {
    const key = await options.secrets?.get(definition.id).catch(() => null);
    if (!key) {
      throw new ProviderError(
        definition.keyMissing ??
          `${definition.name} has no stored API key. Paste the key again in Settings.`,
      );
    }
    return definition.keyEnvironment(key);
  }
  const base =
    hosted && isHostedProvider(definition.id)
      ? await hostedAgentEnvironment(definition.id, options.secrets, options.env)
      : await processEnvironment(options);
  if (definition.repoStyle !== 'codex') {
    return {
      ...base,
      ...definition.conversationEnv?.(home, browsing, repo, options.codexProfiles, options.floor),
    };
  }
  const kept = { ...base };
  delete kept.APP_SERVER_LOGS;
  delete kept.CODEX_ACP_EXTERNAL_SANDBOX;
  const env = {
    ...kept,
    ...definition.conversationEnv?.(
      home,
      browsing,
      repo,
      options.codexProfiles,
      options.floor,
      options.codexGitWrites,
    ),
  };
  return withHiddenServers(env, await codexUserMcpNames(base));
}

export function withGitBashOnly(
  definition: Pick<AgentDefinition, 'repoStyle'>,
  env: Record<string, string>,
  platform: NodeJS.Platform = process.platform,
): Record<string, string> {
  if (platform !== 'win32' || definition.repoStyle !== 'claude') return env;
  return { ...env, CLAUDE_CODE_USE_POWERSHELL_TOOL: '0' };
}

export async function agentEnvironment(
  options: AgentEnvironmentOptions,
  home: string,
  browsing = false,
  repo: CodexRepoOptions | null = null,
  cannotPush = false,
): Promise<Record<string, string>> {
  const base = await baseEnvironment(options, home, browsing, repo);
  const env = withGitBashOnly(
    options.definition,
    withBackgroundedCommands(options.definition, withBackgroundSubagents(options.definition, base)),
  );
  return cannotPush ? withoutPushing(env) : env;
}
