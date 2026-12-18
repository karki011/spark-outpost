import { chmod, link, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import path from 'node:path';
import { SLACKCLI_VERSION, type SlackcliStatus } from '@spark-outpost/contracts';
import {
  olderVersion,
  signInWithBrowser,
  slackcliAccount,
  slackcliVersion,
  slackcliWorkspaces,
} from './account.ts';
import { findInstalledSlackcli } from './find.ts';
import { installSlackcli, slackcliFileIn, SlackcliInstallError } from './install.ts';
import { slackcliAsset } from './release.ts';

export interface SlackcliService {
  status: () => Promise<SlackcliStatus>;
  install: () => Promise<SlackcliStatus>;
  update: () => Promise<SlackcliStatus>;
  signIn: () => Promise<SlackcliStatus>;
  remove: () => Promise<SlackcliStatus>;
}

type MayReplace = (() => Promise<boolean>) | null;
type RecordCopy = (staged: string, target: string) => Promise<void>;

export interface SlackcliServiceDeps {
  recordFile: string;
  find: () => Promise<string | null>;
  account: (file: string) => ReturnType<typeof slackcliAccount>;
  installedVersion: (file: string) => Promise<string | null>;
  workspaces: (file: string) => ReturnType<typeof slackcliWorkspaces>;
  signIn: (file: string) => Promise<boolean>;
  download: (mayReplace: MayReplace, record: RecordCopy) => Promise<string>;
  installable: boolean;
  now?: () => number;
}

const DETAILS_FRESH_MS = 10_000;

const STATUS_REREADS = 2;

async function recorded(recordFile: string): Promise<string | null> {
  try {
    return (await readFile(recordFile, 'utf8')).trim() || null;
  } catch {
    return null;
  }
}

async function fileMark(file: string): Promise<string | null> {
  try {
    const { size, mtimeMs, ino } = await stat(file);
    return `${size}:${mtimeMs}:${ino}`;
  } catch {
    return null;
  }
}

async function installedCopy(recordFile: string): Promise<string | null> {
  const [file, mark] = ((await recorded(recordFile)) ?? '').split('\n');
  if (!file || !mark) return null;
  return (await fileMark(file)) === mark ? file : null;
}

export function slackcliService(deps: SlackcliServiceDeps): SlackcliService {
  let turn: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const mine = turn.then(work, work);
    turn = mine.catch(() => undefined);
    return mine;
  };
  let signingIn = false;
  let signInFailed = false;
  const now = deps.now ?? Date.now;
  let asked: { file: string; at: number; answer: ReturnType<typeof ask> } | null = null;
  const ask = (file: string) =>
    Promise.all([deps.account(file), deps.installedVersion(file), deps.workspaces(file)]);
  const details = (file: string) => {
    const fresh = asked?.file === file && (signingIn || now() - asked.at < DETAILS_FRESH_MS);
    if (!asked || !fresh) asked = { file, at: now(), answer: ask(file) };
    return asked.answer;
  };
  const current = async (file: string) => {
    let found = await details(file);
    for (let again = 0; again < STATUS_REREADS; again += 1) {
      const answer = details(file);
      found = await answer;
      if (asked?.answer === answer) break;
    }
    return found;
  };
  const status = async (): Promise<SlackcliStatus> => {
    const [file, ours] = await Promise.all([deps.find(), installedCopy(deps.recordFile)]);
    const [account, installedVersion, workspaces] = file ? await current(file) : [null, null, []];
    return {
      path: file,
      installedBySpark: file !== null && file === ours,
      installable: deps.installable,
      version: SLACKCLI_VERSION,
      installedVersion,
      updateAvailable:
        installedVersion !== null && olderVersion(installedVersion, SLACKCLI_VERSION),
      signingIn,
      signInFailed,
      account,
      workspaces,
    };
  };
  const download = async (mayReplace: MayReplace) => {
    const before = await recorded(deps.recordFile);
    try {
      await deps.download(mayReplace, async (staged, target) =>
        writeRecord(deps.recordFile, `${target}\n${await fileMark(staged)}\n`),
      );
    } catch (error) {
      if ((await recorded(deps.recordFile)) === before) throw error;
      if (!before) await rm(deps.recordFile, { force: true });
      else
        await writeRecord(deps.recordFile, `${before}\n`).catch(() => {
          throw new SlackcliInstallError(
            `${error instanceof Error ? error.message : 'The install failed.'} Spark also could not restore its record of the copy it installed, so it can no longer update or uninstall that copy.`,
          );
        });
      throw error;
    } finally {
      asked = null;
    }
  };
  return {
    status,
    install: () =>
      inTurn(async () => {
        if (!deps.installable) {
          throw new SlackcliInstallError('Spark has no slackcli download for this computer.');
        }
        if ((await deps.find()) === null) await download(null);
        return status();
      }),
    update: () =>
      inTurn(async () => {
        const current = await status();
        if (current.installedBySpark && current.updateAvailable && deps.installable) {
          await download(async () => (await installedCopy(deps.recordFile)) !== null);
        }
        return status();
      }),
    signIn: async () => {
      const file = await deps.find();
      if (file && !signingIn) {
        signingIn = true;
        signInFailed = false;
        void deps
          .signIn(file)
          .catch(() => false)
          .then((worked) => {
            signInFailed = !worked;
            signingIn = false;
            asked = null;
          });
      }
      return status();
    },
    remove: () =>
      inTurn(async () => {
        await asked?.answer.catch(() => undefined);
        await removeOwnCopy(deps.recordFile);
        await rm(deps.recordFile, { force: true });
        signInFailed = false;
        asked = null;
        return status();
      }),
  };
}

async function writeRecord(recordFile: string, text: string): Promise<void> {
  const staged = `${recordFile}.${randomUUID()}`;
  await mkdir(path.dirname(recordFile), { recursive: true });
  try {
    await writeFile(staged, text);
    await rename(staged, recordFile);
  } catch (error) {
    await rm(staged, { force: true });
    throw error;
  }
}

async function removeOwnCopy(recordFile: string): Promise<void> {
  const [file, mark] = ((await recorded(recordFile)) ?? '').split('\n');
  if (!file || !mark) return;
  const claimed = `${file}.spark-removing-${randomUUID()}`;
  try {
    await rename(file, claimed);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw new SlackcliInstallError(`Spark could not remove ${file}. Remove it yourself.`);
  }
  if ((await fileMark(claimed)) === mark) {
    await rm(claimed, { force: true });
    return;
  }
  try {
    await link(claimed, file);
  } catch {
    throw new SlackcliInstallError(
      `The file at ${file} was not the copy Spark installed, and Spark could not put it back. It is at ${claimed}; move it back yourself.`,
    );
  }
  await rm(claimed, { force: true });
}

function recordFileIn(dataDir: string): string {
  return path.join(dataDir, 'slackcli', 'installed-by-spark');
}

export function realSlackcliService(dataDir: string): SlackcliService {
  const asset = slackcliAsset();
  const binDir = path.join(homedir(), '.local', 'bin');
  return slackcliService({
    recordFile: recordFileIn(dataDir),
    find: () => findInstalledSlackcli(null),
    account: (file) => slackcliAccount(file),
    installedVersion: (file) => slackcliVersion(file),
    workspaces: (file) => slackcliWorkspaces(file),
    signIn: signInWithBrowser,
    download: async (mayReplace, beforePublish) => {
      if (!asset) throw new SlackcliInstallError('No download for this computer.');
      return installSlackcli({ binDir, mayReplace, asset, fetch, beforePublish });
    },
    installable: asset !== null,
  });
}

export function fakeSlackcliService(dataDir: string): SlackcliService {
  const binDir = path.join(dataDir, 'slackcli', 'bin');
  const file = slackcliFileIn(binDir);
  const signedInFile = path.join(binDir, 'signed-in');
  return slackcliService({
    recordFile: recordFileIn(dataDir),
    find: async () => ((await findInstalledSlackcli(binDir)) === file ? file : null),
    account: async () =>
      (await recorded(signedInFile)) ? { status: 'ok', workspace: 'Acme', user: 'alice' } : null,
    installedVersion: async () => SLACKCLI_VERSION,
    workspaces: async () =>
      (await recorded(signedInFile))
        ? [
            { name: 'Acme', isDefault: true },
            { name: 'Side Project', isDefault: false },
          ]
        : [],
    signIn: async () => {
      await writeFile(signedInFile, 'yes');
      return true;
    },
    download: async (_mayReplace, record) => {
      await mkdir(binDir, { recursive: true });
      await rm(signedInFile, { force: true });
      await writeFile(file, '#!/bin/sh\nexit 1\n');
      await chmod(file, 0o755);
      await record(file, file);
      return file;
    },
    installable: true,
  });
}
