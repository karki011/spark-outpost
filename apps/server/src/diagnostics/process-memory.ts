import { execFile } from 'node:child_process';
import path from 'node:path';
import type { ServerMemory } from '@spark-outpost/contracts';

const PS_TIMEOUT_MS = 5_000;
const PS_MAX_BUFFER = 8 * 1024 * 1024;
const WORKER_HELPERS: ReadonlySet<string> = new Set(['esbuild']);
const MIN_DATABASE_PROCESSES = 3;
const ROW = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/;

export interface ProcessRow {
  pid: number;
  parent: number;
  bytes: number;
  command: string;
}

export interface SparkProcesses {
  api: number;
  workers: readonly number[];
  database: readonly number[];
}

export function parseProcessList(output: string): ProcessRow[] {
  return output.split('\n').flatMap((line) => {
    const match = ROW.exec(line);
    if (!match) return [];
    return [
      {
        pid: Number(match[1]),
        parent: Number(match[2]),
        bytes: Number(match[3]) * 1024,
        command: match[4] ?? '',
      },
    ];
  });
}

function childrenByParent(rows: readonly ProcessRow[]): Map<number, ProcessRow[]> {
  const children = new Map<number, ProcessRow[]>();
  for (const row of rows) {
    const siblings = children.get(row.parent) ?? [];
    siblings.push(row);
    children.set(row.parent, siblings);
  }
  return children;
}

function tree(root: ProcessRow, children: ReadonlyMap<number, ProcessRow[]>): ProcessRow[] {
  const seen = new Map<number, ProcessRow>();
  const pending = [root];
  for (let row = pending.pop(); row; row = pending.pop()) {
    if (seen.has(row.pid)) continue;
    seen.set(row.pid, row);
    pending.push(...(children.get(row.pid) ?? []));
  }
  return [...seen.values()];
}

function totalBytes(rows: readonly (ProcessRow | undefined)[]): number {
  return rows.reduce((total, row) => total + (row?.bytes ?? 0), 0);
}

function largestBytes(rows: readonly ProcessRow[]): number {
  return rows.reduce((largest, row) => Math.max(largest, row.bytes), 0);
}

function sharedHost(api: ProcessRow | undefined, workers: readonly ProcessRow[]): number | null {
  if (!api || api.parent <= 1) return null;
  return workers.some((worker) => worker.parent === api.parent) ? api.parent : null;
}

function postmaster(
  byPid: ReadonlyMap<number, ProcessRow>,
  database: readonly number[],
): ProcessRow | null {
  const parents = new Set(database.map((pid) => byPid.get(pid)?.parent));
  const [parent] = parents;
  if (database.length < MIN_DATABASE_PROCESSES || parents.size !== 1 || parent === undefined) {
    return null;
  }
  const row = byPid.get(parent);
  return row && /postgres/i.test(row.command) ? row : null;
}

function startedForAgents(row: ProcessRow): boolean {
  return !WORKER_HELPERS.has(path.basename(row.command));
}

export function serverMemory(rows: readonly ProcessRow[], spark: SparkProcesses): ServerMemory {
  const byPid = new Map(rows.map((row) => [row.pid, row]));
  const children = childrenByParent(rows);
  const api = byPid.get(spark.api);
  const workers = spark.workers.flatMap((pid) => byPid.get(pid) ?? []);
  const host = sharedHost(api, workers);
  const started = workers.flatMap((worker) => children.get(worker.pid) ?? []);
  const agents = started.filter(startedForAgents);
  const helpers = started.filter((row) => !startedForAgents(row));
  const database = postmaster(byPid, spark.database);
  return {
    server: totalBytes([api, ...workers, ...helpers, host === null ? undefined : byPid.get(host)]),
    database: database ? largestBytes(tree(database, children)) : 0,
    agents: {
      count: agents.length,
      bytes: totalBytes(agents.flatMap((agent) => tree(agent, children))),
    },
  };
}

export function listProcesses(): Promise<ProcessRow[] | null> {
  if (process.platform === 'win32') return Promise.resolve(null);
  return new Promise((resolve) => {
    execFile(
      'ps',
      ['-axo', 'pid=,ppid=,rss=,comm='],
      { timeout: PS_TIMEOUT_MS, maxBuffer: PS_MAX_BUFFER },
      (error, output) => resolve(error ? null : parseProcessList(String(output))),
    );
  });
}
