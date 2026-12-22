import { basename, join } from 'node:path';
import type { RunCommand } from '../../setup/command.ts';
import { verifySha256 } from './checksum.ts';
import { signingTeam } from './code-sign.ts';
import { downloadFile, remoteSize } from './download.ts';
import { AgentInstallError, type InstallEngine } from './engine-types.ts';
import { extractAgent, noSpace } from './extract.ts';
import { installLimits, type InstallLimits } from './limits.ts';
import type { DownloadPlan, InstallPlan } from './plan-schema.ts';
import { createLock, openStaging, putInPlace, removeFolder, stagingPaths } from './placement.ts';
import { sweepInstalls } from './sweep.ts';

export interface InstallEngineOptions {
  root: string;
  fetch: typeof fetch;
  runCommand: RunCommand;
  limits?: Partial<InstallLimits>;
}

export function displayRuns(plan: InstallPlan): string[] {
  if (plan.method === 'download') return [basename(plan.command), ...plan.args];
  if (plan.method === 'npx') return ['npx', '-y', plan.package, ...plan.args];
  return ['uvx', plan.package, ...plan.args];
}

function installError(error: unknown): AgentInstallError {
  if (error instanceof AgentInstallError) return error;
  const code = (error as NodeJS.ErrnoException | null)?.code;
  if (code === 'ENOSPC' || code === 'EDQUOT') return noSpace();
  const detail = error instanceof Error ? error.message : String(error);
  return new AgentInstallError('unexpected', `Spark couldn’t save the agent: ${detail}`);
}

async function step<T>(signal: AbortSignal, work: () => Promise<T>): Promise<T> {
  signal.throwIfAborted();
  try {
    return await work();
  } catch (error) {
    signal.throwIfAborted();
    throw installError(error);
  }
}

export function createInstallEngine(options: InstallEngineOptions): InstallEngine {
  const { root, runCommand } = options;
  const limits = installLimits(options.limits);
  const lock = createLock();
  const folderFor = (plan: DownloadPlan) => join(root, plan.registryId, plan.version);

  return {
    folderFor,

    downloadSize: (address, signal) =>
      remoteSize(address, { fetch: options.fetch, limits, signal }),

    download: ({ installId, plan, signal }, onProgress) =>
      step(signal, async () => {
        const { partial, download } = await openStaging(root, installId);
        await downloadFile({
          address: plan.address,
          partial,
          file: download,
          fetch: options.fetch,
          limits,
          signal,
          onProgress,
        });
      }),

    verify: ({ installId, plan, signal }) =>
      step(signal, () => verifySha256(stagingPaths(root, installId).download, plan.sha256, signal)),

    place: ({ installId, plan, signal }) =>
      step(signal, async () => {
        const paths = await openStaging(root, installId);
        await extractAgent({
          file: paths.download,
          folder: paths.unpacked,
          command: plan.command,
          limits,
          signal,
          runCommand,
        });
        const team = await signingTeam(runCommand, join(paths.unpacked, plan.command));
        const folder = folderFor(plan);
        await lock(async () => {
          signal.throwIfAborted();
          await putInPlace(root, paths, folder);
        });
        return { folder, command: join(folder, plan.command), signingTeam: team };
      }),

    discard: (installId) => removeFolder(stagingPaths(root, installId).folder),

    sweep: (input) => lock(() => sweepInstalls(root, input)),
  };
}
