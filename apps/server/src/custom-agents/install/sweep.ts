import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { agentRegistryIdSchema, agentVersionSchema } from '@spark-outpost/contracts';
import type { SweepInput } from './engine-types.ts';
import { isRealFolder, removeFolder, removeIfEmpty, stagingRoot } from './placement.ts';

async function foldersIn(parent: string): Promise<string[]> {
  if (!(await isRealFolder(parent))) return [];
  const children = await readdir(parent, { withFileTypes: true });
  return children.filter((child) => child.isDirectory()).map((child) => child.name);
}

function versionKey(folder: string): string {
  return folder.split('/').filter(Boolean).slice(-2).join('/').toLowerCase();
}

async function tryRemove(folder: string): Promise<void> {
  await removeFolder(folder).catch(() => {});
}

export async function sweepInstalls(
  root: string,
  { references, inUse }: SweepInput,
): Promise<void> {
  if (!(await isRealFolder(root))) return;
  const staged = await foldersIn(stagingRoot(root));
  const { folders, installIds } = await references();
  const kept = new Set([...folders].map(versionKey));

  for (const installId of staged) {
    if (!installIds.has(installId)) await tryRemove(join(stagingRoot(root), installId));
  }
  for (const registryId of await foldersIn(root)) {
    if (!agentRegistryIdSchema.safeParse(registryId).success) continue;
    const agentFolder = join(root, registryId);
    for (const version of await foldersIn(agentFolder)) {
      if (!agentVersionSchema.safeParse(version).success) continue;
      const folder = join(agentFolder, version);
      if (kept.has(versionKey(folder))) continue;
      if (await inUse(registryId, folder).catch(() => true)) continue;
      await tryRemove(folder);
    }
    await removeIfEmpty(agentFolder);
  }
}
