import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { z } from 'zod';
import { isAlive, killProcessTree, powerShellOutput } from './process-group.ts';

const run = promisify(execFile);
const recordSchema = z.object({ pid: z.number().int().positive(), started: z.string().min(1) });
const RECHECK_MS = 50;

async function windowsStartedAt(pid: number): Promise<string | null> {
  const query = `(Get-CimInstance Win32_Process -Filter 'ProcessId=${pid}').CreationDate`;
  const stdout = await powerShellOutput(
    `$d = ${query}; if ($d) { $d.ToUniversalTime().ToString('o') }`,
  );
  return stdout.trim() || null;
}

export async function processStartedAt(pid: number): Promise<string | null> {
  try {
    if (process.platform === 'win32') return await windowsStartedAt(pid);
    const { stdout } = await run('/bin/ps', ['-o', 'lstart=', '-p', String(pid)], {
      env: { ...process.env, LC_ALL: 'C' },
    });
    return stdout.trim() || null;
  } catch {
    return null;
  }
}

export interface ProcessIdentity {
  pid: number;
  started: string;
}

let self: Promise<ProcessIdentity> | null = null;

export function thisProcess(): Promise<ProcessIdentity> {
  self ??= processStartedAt(process.pid).then((started) => ({
    pid: process.pid,
    started: started ?? '',
  }));
  return self;
}

export async function stillRuns({ pid, started }: ProcessIdentity): Promise<boolean> {
  if (!isAlive(pid)) return false;
  if (pid === process.pid || started === '') return true;
  const seen = await processStartedAt(pid);
  return seen === null ? isAlive(pid) : seen === started;
}

const pendingRecords = new Map<string, Promise<void>>();

export function recordProcess(file: string, pid: number): Promise<void> {
  const previous = pendingRecords.get(file) ?? Promise.resolve();
  const next = previous.then(() => writeRecord(file, pid)).catch(() => undefined);
  pendingRecords.set(file, next);
  void next.then(() => {
    if (pendingRecords.get(file) === next) pendingRecords.delete(file);
  });
  return next;
}

async function writeRecord(file: string, pid: number): Promise<void> {
  const started = await processStartedAt(pid);
  if (!started) return;
  const partial = `${file}.${randomUUID()}.partial`;
  await writeFile(partial, JSON.stringify({ pid, started }), { mode: 0o600 });
  await rename(partial, file);
}

async function recorded(file: string): Promise<z.infer<typeof recordSchema> | null> {
  try {
    return recordSchema.parse(JSON.parse(await readFile(file, 'utf8')));
  } catch {
    return null;
  }
}

export async function endRecordedProcess(
  file: string,
  kill: (pid: number) => Promise<void> | void = killProcessTree,
): Promise<boolean> {
  const earlier = await recorded(file);
  if (!earlier || !isAlive(earlier.pid)) return false;
  if ((await processStartedAt(earlier.pid)) !== earlier.started) return false;
  await kill(earlier.pid);
  while (isAlive(earlier.pid) && (await processStartedAt(earlier.pid)) === earlier.started)
    await new Promise((done) => setTimeout(done, RECHECK_MS));
  return true;
}
