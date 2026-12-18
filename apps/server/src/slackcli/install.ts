import { createHash, randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { chmod, link, lstat, mkdir, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { slackcliAssetUrl, type SlackcliAsset } from './release.ts';

const DOWNLOAD_MS = 5 * 60_000;

export class SlackcliInstallError extends Error {}

export function slackcliFileIn(binDir: string, platform: string = process.platform): string {
  return path.join(binDir, platform === 'win32' ? 'slackcli.exe' : 'slackcli');
}

export interface InstallSlackcliDeps {
  binDir: string;
  mayReplace: (() => Promise<boolean>) | null;
  asset: SlackcliAsset;
  fetch: typeof fetch;
  beforePublish?: (staged: string, target: string) => Promise<void>;
}

async function download(url: string, file: string, asset: SlackcliAsset, get: typeof fetch) {
  const response = await get(url, { redirect: 'follow', signal: AbortSignal.timeout(DOWNLOAD_MS) });
  if (!response.ok || !response.body) {
    throw new SlackcliInstallError(`The download failed (HTTP ${response.status}).`);
  }
  const hash = createHash('sha256');
  let bytes = 0;
  const counted = Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]);
  counted.on('data', (chunk: Buffer) => {
    bytes += chunk.length;
    hash.update(chunk);
    if (bytes > asset.bytes)
      counted.destroy(new SlackcliInstallError('The download is too large.'));
  });
  await pipeline(counted, createWriteStream(file, { mode: 0o600 }));
  if (bytes !== asset.bytes || hash.digest('hex') !== asset.sha256) {
    throw new SlackcliInstallError(
      'The downloaded file did not match the expected checksum, so Spark did not install it.',
    );
  }
}

async function exists(file: string): Promise<boolean> {
  try {
    await lstat(file);
    return true;
  } catch {
    return false;
  }
}

async function publishNew(partial: string, target: string): Promise<void> {
  try {
    await link(partial, target);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
      throw new SlackcliInstallError(`Spark could not put slackcli at ${target}.`);
    }
    throw new SlackcliInstallError(
      `A file appeared at ${target} during the download, so Spark left it alone. Move it, then try again.`,
    );
  }
  await rm(partial, { force: true }).catch(() => undefined);
}

export async function installSlackcli(deps: InstallSlackcliDeps): Promise<string> {
  const target = slackcliFileIn(deps.binDir);
  const partial = path.join(deps.binDir, `.slackcli-download-${randomUUID()}`);
  await mkdir(deps.binDir, { recursive: true });
  if (!deps.mayReplace && (await exists(target))) {
    throw new SlackcliInstallError(
      `A file is already at ${target}, and Spark will not replace a file it did not install. Move it, then try again.`,
    );
  }
  try {
    await download(slackcliAssetUrl(deps.asset), partial, deps.asset, deps.fetch);
    await chmod(partial, 0o755);
    if (deps.mayReplace && !(await deps.mayReplace())) {
      throw new SlackcliInstallError(
        `The file at ${target} changed during the download, so Spark left it alone.`,
      );
    }
    await deps.beforePublish?.(partial, target);
    if (deps.mayReplace) await rename(partial, target);
    else await publishNew(partial, target);
    return target;
  } catch (error) {
    await rm(partial, { force: true });
    if (error instanceof SlackcliInstallError) throw error;
    throw new SlackcliInstallError('Spark could not download slackcli. Check your connection.');
  }
}
