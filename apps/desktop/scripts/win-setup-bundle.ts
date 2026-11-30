import { spawn } from 'node:child_process';
import { createReadStream, createWriteStream } from 'node:fs';
import { cp, mkdir, readdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { dotnet, requireDotnet } from './win-helper-bundle.ts';

const WHAT = 'Spark Outpost Setup';
const SETUP_EXE = 'spark-setup.exe';
export const SETUP_MAGIC = 'SPKSETUP';

interface SetupMeta {
  version: string;
  productName: string;
  appExe: string;
  installDir: string;
  unpackedBytes: number;
}

function project(repoRoot: string): string {
  return path.join(repoRoot, 'apps/desktop/native/win-setup');
}

function winSetupStub(repoRoot: string): string {
  return path.join(repoRoot, '.local/win-setup/x64', SETUP_EXE);
}

export function setupMetaText(meta: SetupMeta): string {
  return [
    `version=${meta.version}`,
    `productName=${meta.productName}`,
    `appExe=${meta.appExe}`,
    `installDir=${meta.installDir}`,
    `unpackedBytes=${meta.unpackedBytes}`,
    '',
  ].join('\n');
}

function setupTrailer(installerLength: number, metaLength: number): Buffer {
  const trailer = Buffer.alloc(24);
  trailer.writeBigInt64LE(BigInt(installerLength), 0);
  trailer.writeBigInt64LE(BigInt(metaLength), 8);
  trailer.write(SETUP_MAGIC, 16, 'ascii');
  return trailer;
}

export function setupArtifactName(installer: string): string {
  if (!installer.endsWith('-x64.exe')) throw new Error(`Not a Windows x64 installer: ${installer}`);
  return `${installer.slice(0, -'.exe'.length)}-setup.exe`;
}

async function folderBytes(dir: string): Promise<number> {
  let total = 0;
  for (const entry of await readdir(dir, { withFileTypes: true, recursive: true })) {
    if (entry.isFile()) total += (await stat(path.join(entry.parentPath, entry.name))).size;
  }
  return total;
}

export async function buildWinSetup(repoRoot: string): Promise<string> {
  await requireDotnet(WHAT);
  const scratch = path.join(repoRoot, '.local/win-setup/build');
  await rm(scratch, { recursive: true, force: true });
  await dotnet([
    'build',
    path.join(project(repoRoot), 'src/SparkSetup.csproj'),
    '-c',
    'Release',
    '-o',
    scratch,
    '--nologo',
  ]);
  const stub = winSetupStub(repoRoot);
  await rm(path.dirname(stub), { recursive: true, force: true });
  await mkdir(path.dirname(stub), { recursive: true });
  await cp(path.join(scratch, SETUP_EXE), stub);
  return stub;
}

function renderScreens(stub: string, outDir: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(stub, ['--render', outDir], { stdio: ['ignore', 'inherit', 'inherit'] });
    child.once('error', reject);
    child.once('exit', (code) =>
      code === 0 ? resolve() : reject(new Error(`The setup layout check failed (exit ${code}).`)),
    );
  });
}

export async function testWinSetup(repoRoot: string, screenshots: string): Promise<void> {
  await requireDotnet(WHAT);
  await dotnet([
    'test',
    path.join(project(repoRoot), 'tests/SparkSetup.Tests.csproj'),
    '-c',
    'Release',
    '--nologo',
  ]);
  await renderScreens(await buildWinSetup(repoRoot), screenshots);
}

async function present(file: string): Promise<boolean> {
  return stat(file).then(
    (info) => info.isFile(),
    () => false,
  );
}

export async function wrapWinSetup(options: {
  stub: string;
  installer: string;
  meta: SetupMeta;
}): Promise<string> {
  const out = setupArtifactName(options.installer);
  const meta = Buffer.from(setupMetaText(options.meta), 'utf8');
  const installerLength = (await stat(options.installer)).size;
  const output = createWriteStream(out);
  await pipeline(createReadStream(options.stub), output, { end: false });
  await pipeline(createReadStream(options.installer), output, { end: false });
  await new Promise<void>((resolve, reject) => {
    output.once('error', reject);
    output.end(Buffer.concat([meta, setupTrailer(installerLength, meta.length)]), resolve);
  });
  return out;
}

export async function wrapWinSetups(options: {
  repoRoot: string;
  artifacts: string[];
  unpackedDir: string;
  version: string;
  productName: string;
  installDir: string;
}): Promise<string[]> {
  const stub = winSetupStub(options.repoRoot);
  if (!(await present(stub))) {
    console.log(
      `Note: no setup window at ${stub}, so this build has only the plain installer. Run pnpm desktop:win-setup on Windows to include it.`,
    );
    return [];
  }
  const installers = options.artifacts.filter((file) => file.endsWith('-windows-alpha-x64.exe'));
  const unpackedBytes = await folderBytes(options.unpackedDir);
  const wrapped: string[] = [];
  for (const installer of installers)
    wrapped.push(
      await wrapWinSetup({
        stub,
        installer,
        meta: {
          version: options.version,
          productName: options.productName,
          appExe: `${options.productName}.exe`,
          installDir: options.installDir,
          unpackedBytes,
        },
      }),
    );
  return wrapped;
}
