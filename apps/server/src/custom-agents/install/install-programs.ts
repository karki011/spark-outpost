import { delimiter, isAbsolute, join } from 'node:path';
import { isProgram } from '../found-agents.ts';
import type { PackageProgram } from './engine-types.ts';

const PROGRAMS: readonly PackageProgram[] = ['npx', 'uvx'];

async function onPath(program: PackageProgram, folders: readonly string[]): Promise<boolean> {
  for (const folder of folders) {
    if (await isProgram(join(folder, program))) return true;
  }
  return false;
}

export async function installPrograms(
  loginPath: string | null,
): Promise<ReadonlySet<PackageProgram>> {
  const folders = (loginPath ?? '').split(delimiter).filter((folder) => isAbsolute(folder));
  const found = await Promise.all(PROGRAMS.map((program) => onPath(program, folders)));
  return new Set(PROGRAMS.filter((_, index) => found[index]));
}
