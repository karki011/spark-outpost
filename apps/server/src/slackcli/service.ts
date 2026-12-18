import { chmod, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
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

export interface SlackcliServiceDeps {
  recordFile: string;
  find: () => Promise<string | null>;
  account: (file: string) => ReturnType<typeof slackcliAccount>;
  installedVersion: (file: string) => Promise<string | null>;
  workspaces: (file: string) => ReturnType<typeof slackcliWorkspaces>;
  signIn: (file: string) => Promise<boolean>;
  download: (mayReplace: MayReplace) => Promise<string>;
  installable: boolean;
  now?: () => number;
}

const DETAILS_FRESH_MS = 10_000;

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
  const status = async (): Promise<SlackcliStatus> => {
    const [file, ours] = await Promise.all([deps.find(), installedCopy(deps.recordFile)]);
    const [account, installedVersion, workspaces] = file ? await details(file) : [null, null, []];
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
    try {
      const file = await deps.download(mayReplace);
      await mkdir(path.dirname(deps.recordFile), { recursive: true });
      await writeFile(deps.recordFile, `${file}\n${await fileMark(file)}\n`);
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
        const ours = await installedCopy(deps.recordFile);
        if (ours) await rm(ours, { force: true });
        await rm(deps.recordFile, { force: true });
        signInFailed = false;
        asked = null;
        return status();
      }),
  };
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
    download: async (mayReplace) => {
      if (!asset) throw new SlackcliInstallError('No download for this computer.');
      return installSlackcli({ binDir, mayReplace, asset, fetch });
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
    download: async () => {
      await mkdir(binDir, { recursive: true });
      await rm(signedInFile, { force: true });
      await writeFile(file, '#!/bin/sh\nexit 1\n');
      await chmod(file, 0o755);
      return file;
    },
    installable: true,
  });
}
