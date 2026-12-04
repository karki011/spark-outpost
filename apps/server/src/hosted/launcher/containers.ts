import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import {
  INSTALL_LABEL,
  RESERVED_LABELS,
  RUN_KEY_LABEL,
  RUN_LABEL,
  VERSION_ARGS,
  containerName,
  createArgs,
  execArgs,
  imageLabelsArgs,
  inspectArgs,
  listArgs,
  logsArgs,
  prepareHomeArgs,
  prepareHomesRootArgs,
  removeArgs,
  runKeyOf,
  startArgs,
  statsArgs,
  stopArgs,
} from './docker-args.ts';
import type { DockerRunner } from './docker.ts';
import { LauncherRefusal, RUN_ID, runIdOf } from './requests.ts';
import type { LauncherSettings } from './settings.ts';

export interface RunSummary {
  id: string;
  state: 'running' | 'stopped';
  created: string;
  memoryBytes?: number;
}

export interface RunContainers {
  startExec(id: string, wanted: () => boolean): Promise<ChildProcessWithoutNullStreams | null>;
  stop(id: string): Promise<void>;
  remove(id: string): Promise<void>;
  list(): Promise<RunSummary[]>;
  logs(id: string, tail: number): Promise<string>;
}

interface Inspected {
  labels: Record<string, string>;
  running: boolean;
}

const MIN_API_VERSION = [1, 45] as const;
export const MAX_LOG_BYTES = 64 * 1024;
const UNITS: Record<string, number> = {
  B: 1,
  KiB: 1024,
  MiB: 1024 ** 2,
  GiB: 1024 ** 3,
  TiB: 1024 ** 4,
  kB: 1000,
  KB: 1000,
  MB: 1000 ** 2,
  GB: 1000 ** 3,
  TB: 1000 ** 4,
};

function failed(operation: string): LauncherRefusal {
  return new LauncherRefusal(502, `Docker could not ${operation} the run container.`);
}

export function apiVersionSupported(version: string): boolean {
  const match = /^(\d+)\.(\d+)$/.exec(version.trim());
  if (!match) return false;
  const major = Number(match[1]);
  const minor = Number(match[2]);
  return (
    major > MIN_API_VERSION[0] || (major === MIN_API_VERSION[0] && minor >= MIN_API_VERSION[1])
  );
}

export async function checkDockerEngine(docker: DockerRunner): Promise<void> {
  const result = await docker.run(VERSION_ARGS);
  if (result.code !== 0) throw new Error('The run launcher cannot reach the Docker engine.');
  if (!apiVersionSupported(result.stdout)) {
    throw new Error(
      'The run launcher needs Docker Engine 26.0 or later (API 1.45) for volume subpaths.',
    );
  }
}

export function imageLabelProblem(labels: Record<string, string> | null): string | null {
  const reserved = RESERVED_LABELS.find((key) => labels !== null && key in labels);
  if (!reserved) return null;
  return `SPARK_RUN_IMAGE carries the label ${reserved}, which only the run launcher may set on a run container.`;
}

async function runImageProblem(docker: DockerRunner, settings: LauncherSettings) {
  const result = await docker.run(imageLabelsArgs(settings));
  if (result.code !== 0) return 'The run launcher cannot inspect SPARK_RUN_IMAGE.';
  return imageLabelProblem(JSON.parse(result.stdout) as Record<string, string> | null);
}

export async function checkRunImage(docker: DockerRunner, settings: LauncherSettings) {
  const problem = await runImageProblem(docker, settings);
  if (problem) throw new Error(problem);
}

export async function prepareHomesRoot(docker: DockerRunner, settings: LauncherSettings) {
  const result = await docker.run(prepareHomesRootArgs(settings));
  if (result.code !== 0) {
    throw new Error('The run launcher could not prepare the homes folder in SPARK_WORK_VOLUME.');
  }
}

export function memoryBytesOf(usage: string): number | undefined {
  const match = /^\s*([0-9]+(?:\.[0-9]+)?)\s*([A-Za-z]+)\s*\//.exec(usage);
  const unit = match ? UNITS[match[2]!] : undefined;
  if (!match || unit === undefined) return undefined;
  return Math.round(Number(match[1]) * unit);
}

export function labelsOf(text: string): Record<string, string> {
  const labels: Record<string, string> = {};
  for (const pair of text.split(',')) {
    const at = pair.indexOf('=');
    if (at > 0) labels[pair.slice(0, at)] = pair.slice(at + 1);
  }
  return labels;
}

function parsedLines(text: string): Record<string, unknown>[] {
  return text
    .split('\n')
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

function inspectedOf(text: string): Inspected {
  const parsed = JSON.parse(text) as {
    Config?: { Labels?: Record<string, string> | null };
    State?: { Running?: boolean };
  };
  return { labels: parsed.Config?.Labels ?? {}, running: parsed.State?.Running === true };
}

export function ownedBy(settings: LauncherSettings, id: string, labels: Record<string, string>) {
  return (
    labels[RUN_LABEL] === id &&
    labels[INSTALL_LABEL] === settings.install &&
    labels[RUN_KEY_LABEL] === runKeyOf(settings, id)
  );
}

export function runContainers(settings: LauncherSettings, docker: DockerRunner): RunContainers {
  const pending = new Map<string, Promise<unknown>>();

  async function inspect(id: string): Promise<Inspected | null> {
    const result = await docker.run(inspectArgs(settings, id));
    if (result.code !== 0) {
      if (/no such (container|object)/i.test(result.stderr)) return null;
      throw failed('inspect');
    }
    const inspected = inspectedOf(result.stdout);
    if (!ownedBy(settings, id, inspected.labels)) {
      throw new LauncherRefusal(403, 'That container is not one of this Spark’s run containers.');
    }
    return inspected;
  }

  async function owned(id: string): Promise<Inspected> {
    const inspected = await inspect(id);
    if (!inspected) throw new LauncherRefusal(404, 'That run has no container.');
    return inspected;
  }

  async function step(args: string[], operation: string): Promise<void> {
    const result = await docker.run(args);
    if (result.code !== 0) throw failed(operation);
  }

  async function create(id: string): Promise<void> {
    const problem = await runImageProblem(docker, settings);
    if (problem) throw new LauncherRefusal(500, problem);
    await step(prepareHomeArgs(settings, id), 'prepare the home of');
    const result = await docker.run(createArgs(settings, id));
    if (result.code !== 0) {
      throw new LauncherRefusal(
        502,
        `Docker could not create the run container; check that /work/trees/${id} and the homes folder exist in the work volume.`,
      );
    }
  }

  async function bringUp(id: string): Promise<void> {
    const inspected = await inspect(id);
    if (!inspected) await create(id);
    if (!inspected?.running) await step(startArgs(settings, id), 'start');
  }

  async function queued<T>(id: string, operation: () => Promise<T>): Promise<T> {
    runIdOf(id);
    const earlier = pending.get(id) ?? Promise.resolve();
    const next = earlier.catch(() => undefined).then(operation);
    pending.set(id, next);
    try {
      return await next;
    } finally {
      if (pending.get(id) === next) pending.delete(id);
    }
  }

  function startExec(id: string, wanted: () => boolean) {
    return queued(id, async () => {
      await bringUp(id);
      return wanted() ? docker.spawn(execArgs(settings, id)) : null;
    });
  }

  function stop(id: string): Promise<void> {
    return queued(id, async () => {
      await owned(id);
      await step(stopArgs(settings, id), 'stop');
    });
  }

  function remove(id: string): Promise<void> {
    return queued(id, async () => {
      await owned(id);
      await step(removeArgs(settings, id), 'remove');
    });
  }

  async function memoryByName(names: string[]): Promise<Map<string, number>> {
    const memory = new Map<string, number>();
    if (names.length === 0) return memory;
    const result = await docker.run(statsArgs(names));
    if (result.code !== 0) return memory;
    for (const row of parsedLines(result.stdout)) {
      const bytes = memoryBytesOf(String(row.MemUsage ?? ''));
      if (typeof row.Name === 'string' && bytes !== undefined) memory.set(row.Name, bytes);
    }
    return memory;
  }

  async function list(): Promise<RunSummary[]> {
    const result = await docker.run(listArgs(settings));
    if (result.code !== 0) throw failed('list');
    const rows = parsedLines(result.stdout).flatMap((row) => {
      const labels = labelsOf(String(row.Labels ?? ''));
      const id = labels[RUN_LABEL] ?? '';
      if (!RUN_ID.test(id) || !ownedBy(settings, id, labels)) return [];
      if (row.Names !== containerName(settings, id)) return [];
      return [
        {
          id,
          name: row.Names,
          running: row.State === 'running',
          created: String(row.CreatedAt ?? ''),
        },
      ];
    });
    const memory = await memoryByName(rows.filter((row) => row.running).map((row) => row.name));
    return rows.map((row) => {
      const summary: RunSummary = {
        id: row.id,
        state: row.running ? 'running' : 'stopped',
        created: row.created,
      };
      const bytes = memory.get(row.name);
      if (row.running && bytes !== undefined) summary.memoryBytes = bytes;
      return summary;
    });
  }

  async function logs(id: string, tail: number): Promise<string> {
    await owned(id);
    const result = await docker.run(logsArgs(settings, id, tail));
    if (result.code !== 0) throw failed('read the logs of');
    const text = Buffer.from(result.stdout + result.stderr, 'utf8');
    return text.subarray(Math.max(0, text.length - MAX_LOG_BYTES)).toString('utf8');
  }

  return {
    startExec,
    stop,
    remove,
    list,
    logs,
  };
}
