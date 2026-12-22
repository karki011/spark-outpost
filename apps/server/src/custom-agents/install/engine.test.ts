import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { downloadPlan, packagePlan } from '../../../test/agent-install-support.ts';
import { runCommand, type RunCommand } from '../../setup/command.ts';
import { gzipTar, zipOf } from './crafted-archives.fixture.ts';
import { createInstallEngine, displayRuns } from './engine.ts';
import type { InstallJob, SweepInput } from './engine-types.ts';
import type { DownloadPlan } from './plan-schema.ts';

const SCRIPT = '#!/bin/sh\necho ready\n';
const NOBODY = () => Promise.resolve(false);

let base: string;
let root: string;
beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), 'agent-engine-'));
  root = join(base, 'agents');
});
afterEach(() => rm(base, { recursive: true, force: true }));

function setUp(bytes: Buffer, run: RunCommand = runCommand) {
  const engine = createInstallEngine({
    root,
    runCommand: run,
    fetch: () => Promise.resolve(new Response(new Uint8Array(bytes))),
  });
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const job = (installId: string, change: Partial<DownloadPlan> = {}): InstallJob => ({
    installId,
    plan: downloadPlan({ sha256, ...change }),
    signal: new AbortController().signal,
  });
  const fetched = async (installId: string, change?: Partial<DownloadPlan>) => {
    const next = job(installId, change);
    await engine.download(next, () => {});
    await engine.verify(next);
    return next;
  };
  return { engine, job, fetched };
}

const references =
  (folders: string[], installIds: string[]): SweepInput['references'] =>
  () =>
    Promise.resolve({ folders: new Set(folders), installIds: new Set(installIds) });

it('downloads, checks and places a bare program that then runs', async () => {
  const { engine, fetched } = setUp(Buffer.from(SCRIPT));
  const job = await fetched('one');
  const placed = await engine.place(job);
  expect(placed).toEqual({
    folder: join(root, 'kiro', '3.10.2'),
    command: join(root, 'kiro', '3.10.2', 'kiro-cli'),
    signingTeam: null,
  });
  expect(engine.folderFor(job.plan)).toBe(placed.folder);
  const { stdout } = await promisify(execFile)(placed.command);
  expect(stdout).toBe('ready\n');
  await engine.discard('one');
  expect(await readdir(join(root, '.staging'))).toEqual([]);
});

it('refuses other bytes than the plan names', async () => {
  const { engine, job } = setUp(Buffer.from(SCRIPT));
  const wrong = job('one', { sha256: 'b'.repeat(64) });
  await engine.download(wrong, () => {});
  await expect(engine.verify(wrong)).rejects.toMatchObject({ reason: 'wrong_checksum' });
  expect(existsSync(join(root, 'kiro'))).toBe(false);
});

it('leaves nothing to launch when an archive is refused', async () => {
  const { engine, fetched } = setUp(zipOf([{ name: '../kiro-cli', body: SCRIPT }]));
  await expect(engine.place(await fetched('one'))).rejects.toMatchObject({
    name: 'AgentInstallError',
    reason: 'unsafe_archive',
  });
  expect(existsSync(join(root, 'kiro'))).toBe(false);
});

it('stops with the reason of its signal', async () => {
  const { engine, job } = setUp(Buffer.from(SCRIPT));
  const reason = new Error('cancelled');
  const cancelled = { ...job('one'), signal: AbortSignal.abort(reason) };
  await expect(engine.download(cancelled, () => {})).rejects.toBe(reason);
  await expect(engine.verify(cancelled)).rejects.toBe(reason);
  await expect(engine.place(cancelled)).rejects.toBe(reason);
  expect(existsSync(root)).toBe(false);
});

it('turns any other failure into a plain install error', async () => {
  const { engine, job } = setUp(Buffer.from(SCRIPT));
  await writeFile(root, 'a file where the folder goes');
  await expect(engine.download(job('one'), () => {})).rejects.toMatchObject({
    name: 'AgentInstallError',
    reason: 'unexpected',
  });
});

it('puts a fresh copy over a broken one', async () => {
  const { engine, fetched } = setUp(Buffer.from(SCRIPT));
  const folder = join(root, 'kiro', '3.10.2');
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, 'leftover'), '');
  await engine.place(await fetched('one'));
  expect(await readdir(folder)).toEqual(['kiro-cli']);
});

it('does not sweep a version while it is being placed', async () => {
  const { engine, fetched } = setUp(Buffer.from(SCRIPT));
  const job = await fetched('one');
  const folder = engine.folderFor(job.plan);
  let release = () => {};
  const reading = new Promise<void>((resolve) => (release = resolve));
  const sweeping = engine.sweep({
    references: async () => {
      await reading;
      return references([], ['one'])();
    },
    inUse: NOBODY,
  });
  const placing = engine.place(job);
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(existsSync(folder)).toBe(false);
  release();
  await Promise.all([sweeping, placing]);
  expect(await readFile(join(folder, 'kiro-cli'), 'utf8')).toBe(SCRIPT);

  await engine.sweep({ references: references([folder], []), inUse: NOBODY });
  expect(existsSync(folder)).toBe(true);
  expect(await readdir(join(root, '.staging'))).toEqual([]);
  await engine.sweep({ references: references([], []), inUse: NOBODY });
  expect(existsSync(join(root, 'kiro'))).toBe(false);
});

describe.skipIf(process.platform !== 'darwin')('with the Mac’s tar', () => {
  it('installs a new version beside the old one', async () => {
    const { engine, fetched } = setUp(gzipTar([{ name: 'kiro-cli', body: SCRIPT }]));
    const first = await engine.place(await fetched('one'));
    const second = await engine.place(await fetched('two', { version: '3.11.0' }));
    expect(existsSync(first.command)).toBe(true);
    expect(existsSync(second.command)).toBe(true);
  });
});

it('shows what will run', () => {
  expect(displayRuns(downloadPlan())).toEqual(['kiro-cli', 'acp']);
  expect(displayRuns(packagePlan())).toEqual(['npx', '-y', 'cline@3.0.77', '--acp']);
  expect(displayRuns(packagePlan({ method: 'uvx', args: [] }))).toEqual(['uvx', 'cline@3.0.77']);
});
