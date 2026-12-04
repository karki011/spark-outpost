import { posix } from 'node:path';

export const RUN_ID = /^[A-Za-z0-9_-]{1,64}$/;
export const RUN_TREES = '/work/trees';
const ENV_NAME = /^[A-Z_][A-Z0-9_]*$/;
const DENIED_ENV = new Set(['NODE_OPTIONS', 'NODE_PATH', 'BASH_ENV', 'ENV', 'HOME', 'TMPDIR']);
const DENIED_ENV_PREFIXES = ['LD_', 'DOCKER_'];
const MAX_ARGS = 4096;
const MAX_ENV = 512;

export interface ExecRequest {
  command: string;
  args: string[];
  cwd: string;
  env: Record<string, string>;
}

export class LauncherRefusal extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function refuse(message: string): never {
  throw new LauncherRefusal(400, message);
}

export function runIdOf(value: string): string {
  if (!RUN_ID.test(value)) throw new LauncherRefusal(400, 'That run id is malformed.');
  return value;
}

export function runTreeOf(id: string): string {
  return posix.join(RUN_TREES, runIdOf(id));
}

function plainString(value: unknown): value is string {
  return typeof value === 'string' && !value.includes('\0');
}

function cwdOf(value: unknown, id: string): string {
  const root = runTreeOf(id);
  if (!plainString(value) || !posix.isAbsolute(value) || posix.normalize(value) !== value) {
    refuse('The working folder must be a plain absolute path.');
  }
  if (value !== root && !value.startsWith(`${root}/`)) {
    refuse('The working folder must be inside the run’s own tree.');
  }
  return value;
}

function envNameAllowed(name: string): boolean {
  if (!ENV_NAME.test(name) || DENIED_ENV.has(name)) return false;
  return !DENIED_ENV_PREFIXES.some((prefix) => name.startsWith(prefix));
}

function envOf(value: unknown): Record<string, string> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    refuse('The environment must be a map of names to strings.');
  }
  const entries = Object.entries(value);
  if (entries.length > MAX_ENV) refuse('The environment has too many entries.');
  const env: Record<string, string> = {};
  for (const [name, entry] of entries) {
    if (!envNameAllowed(name)) refuse(`The environment name ${JSON.stringify(name)} is refused.`);
    if (!plainString(entry)) refuse(`The environment value of ${name} must be a plain string.`);
    env[name] = entry;
  }
  return env;
}

function argsOf(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > MAX_ARGS || !value.every(plainString)) {
    refuse('The arguments must be a list of plain strings.');
  }
  return [...value];
}

export function execRequestOf(value: unknown, id: string): ExecRequest {
  if (typeof value !== 'object' || value === null) refuse('The exec request must be an object.');
  const body = value as Record<string, unknown>;
  const allowed = new Set(['command', 'args', 'cwd', 'env']);
  if (Object.keys(body).some((key) => !allowed.has(key)))
    refuse('The exec request has unknown fields.');
  if (!plainString(body.command) || body.command.length === 0) refuse('The command is missing.');
  return {
    command: body.command,
    args: argsOf(body.args),
    cwd: cwdOf(body.cwd, id),
    env: envOf(body.env),
  };
}
