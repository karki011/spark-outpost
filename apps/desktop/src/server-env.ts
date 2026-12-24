import { API_TOKEN_ENV, BROWSER_HOST_ENV } from '@spark-outpost/contracts';
import type { ChannelConfig, ChannelPaths } from './channel.ts';

export const POSTGRES_LOCALE = 'en_US.UTF-8';

export interface ServerLaunch {
  config: ChannelConfig;
  paths: ChannelPaths;
  databaseUrl: string;
  apiPort: number;
  apiOrigin: string;
  token: string;
  version: string;
  webRoot: string;
  tmuxBin: string;
  cloudflaredBin: string;
  baseEnv: NodeJS.ProcessEnv;
}

const LAUNCHER_OWNED = [
  API_TOKEN_ENV,
  'SPARK_GITHUB_GATEWAY_TOKEN',
  'DATABASE_URL',
  'TEST_DATABASE_URL',
  'API_HOST',
  'API_PORT',
  'ALLOWED_ORIGINS',
  'SECRET_STORE',
  'MEMORY_SECRETS',
  'AGENT_RUNTIME',
  'FAKE_ACP_AGENT',
  'KEYCHAIN_SERVICE',
  'BRANCH_PREFIX',
  'SPARK_LINK_SCHEME',
  'BACKUP_DIR',
  'WEB_ROOT',
  'NODE_OPTIONS',
  'SPARK_APP_VERSION',
  'SPARK_LOG_DIR',
  'SPARK_DATA_DIR',
  'SPARK_TMUX_BIN',
  'SPARK_CLOUDFLARED_BIN',
  BROWSER_HOST_ENV,
];

function inherited(baseEnv: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const env = { ...baseEnv };
  for (const name of LAUNCHER_OWNED) delete env[name];
  return env;
}

export function browserWorkerEnv(launch: ServerLaunch): NodeJS.ProcessEnv {
  const env = workerEnv(launch);
  const token = launch.baseEnv.SPARK_GITHUB_GATEWAY_TOKEN;
  if (token) env.SPARK_GITHUB_GATEWAY_TOKEN = token;
  return { ...env, [BROWSER_HOST_ENV]: '1' };
}

export function workerEnv(launch: ServerLaunch): NodeJS.ProcessEnv {
  return {
    ...inherited(launch.baseEnv),
    LC_ALL: POSTGRES_LOCALE,
    DATABASE_URL: launch.databaseUrl,
    KEYCHAIN_SERVICE: launch.config.keychainService,
    BRANCH_PREFIX: launch.config.branchPrefix,
    SPARK_DATA_DIR: launch.paths.userData,
  };
}

export function apiEnv(launch: ServerLaunch): NodeJS.ProcessEnv {
  return {
    ...workerEnv(launch),
    API_PORT: String(launch.apiPort),
    SPARK_LINK_SCHEME: launch.config.linkScheme,
    ALLOWED_ORIGINS: launch.apiOrigin,
    WEB_ROOT: launch.webRoot,
    SPARK_APP_VERSION: launch.version,
    SPARK_LOG_DIR: launch.paths.logs,
    SPARK_TMUX_BIN: launch.tmuxBin,
    SPARK_CLOUDFLARED_BIN: launch.cloudflaredBin,
    [API_TOKEN_ENV]: launch.token,
  };
}
