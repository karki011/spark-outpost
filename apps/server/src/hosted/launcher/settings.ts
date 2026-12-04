import { isAbsolute } from 'node:path';

export interface LauncherSettings {
  socket: string;
  token: string;
  image: string;
  memory: string;
  cpus: string;
  pids: number;
  network: string;
  workVolume: string;
  uid: number;
  gid: number;
  install: string;
  wrapper: string;
  clientUid: number;
  clientGid: number;
}

export const DEFAULT_WRAPPER = '/app/apps/server/src/hosted/launcher/run-exec.ts';
const MIN_TOKEN_LENGTH = 32;
const TOKEN = /^[\x21-\x7e]+$/;
const DOCKER_NAME = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,62}$/;
const INSTALL = /^[a-z0-9][a-z0-9_.-]{0,39}$/;
const IMAGE = /^[a-z0-9][a-z0-9._/:@-]{0,254}$/;
const MEMORY = /^[1-9][0-9]{0,6}[kmg]$/;
const CPUS = /^(?:[1-9][0-9]{0,2}|0)(?:\.[0-9]{1,2})?$/;
const POSITIVE_INTEGER = /^[1-9][0-9]{0,8}$/;
const ID_NUMBER = /^(?:0|[1-9][0-9]{0,8})$/;
const WRAPPER = /^\/[A-Za-z0-9._/-]+\.(?:ts|mjs|js)$/;

type Env = Record<string, string | undefined>;

class LauncherSettingsError extends Error {}

function setting(env: Env, key: string, pattern: RegExp): string {
  const value = env[key]?.trim();
  if (!value || !pattern.test(value)) {
    throw new LauncherSettingsError(`Set ${key} for the run launcher; it is missing or malformed.`);
  }
  return value;
}

function tokenOf(env: Env): string {
  const value = env.SPARK_LAUNCHER_TOKEN ?? '';
  if (value.length < MIN_TOKEN_LENGTH || !TOKEN.test(value)) {
    throw new LauncherSettingsError(
      `Set SPARK_LAUNCHER_TOKEN to at least ${MIN_TOKEN_LENGTH} printable characters.`,
    );
  }
  return value;
}

function socketOf(env: Env): string {
  const value = env.SPARK_LAUNCHER_SOCKET?.trim() ?? '';
  if (!isAbsolute(value) || value.length > 100) {
    throw new LauncherSettingsError('Set SPARK_LAUNCHER_SOCKET to an absolute path.');
  }
  return value;
}

function cpusOf(env: Env): string {
  const value = setting(env, 'SPARK_RUN_CPUS', CPUS);
  if (Number(value) <= 0) {
    throw new LauncherSettingsError(
      'Set SPARK_RUN_CPUS for the run launcher; it is missing or malformed.',
    );
  }
  return value;
}

export function loadLauncherSettings(env: Env): LauncherSettings {
  const wrapper = env.SPARK_RUN_WRAPPER?.trim()
    ? setting(env, 'SPARK_RUN_WRAPPER', WRAPPER)
    : DEFAULT_WRAPPER;
  return {
    socket: socketOf(env),
    token: tokenOf(env),
    image: setting(env, 'SPARK_RUN_IMAGE', IMAGE),
    memory: setting(env, 'SPARK_RUN_MEMORY', MEMORY),
    cpus: cpusOf(env),
    pids: Number(setting(env, 'SPARK_RUN_PIDS', POSITIVE_INTEGER)),
    network: setting(env, 'SPARK_RUN_NETWORK', DOCKER_NAME),
    workVolume: setting(env, 'SPARK_WORK_VOLUME', DOCKER_NAME),
    uid: Number(setting(env, 'SPARK_RUN_UID', POSITIVE_INTEGER)),
    gid: Number(setting(env, 'SPARK_RUN_GID', POSITIVE_INTEGER)),
    install: setting(env, 'SPARK_INSTALL', INSTALL),
    wrapper,
    clientUid: Number(setting(env, 'SPARK_LAUNCHER_CLIENT_UID', ID_NUMBER)),
    clientGid: Number(setting(env, 'SPARK_LAUNCHER_CLIENT_GID', ID_NUMBER)),
  };
}
