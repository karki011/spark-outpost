import { realpath } from 'node:fs/promises';
import type { Queryable } from '../../persistence/db.ts';
import { registryAgentRunsActive } from '../../persistence/registry-agents.ts';
import { runCommandWithBuffer } from '../../setup/command.ts';
import { PROCESS_LIST_MAX_BYTES } from '../../terminal/process-group.ts';
import type { SweepInput } from './engine-types.ts';

const PS_TIMEOUT_MS = 10_000;
const PATH_ENDS = new Set([undefined, '/', ' ', '\n', '\t', '"', "'", ':', ',']);

export type ListProcesses = () => Promise<string | null>;

async function processColumn(column: 'args' | 'comm'): Promise<string | null> {
  const args = ['-axww', '-o', `${column}=`];
  const result = await runCommandWithBuffer('/bin/ps', args, PS_TIMEOUT_MS, PROCESS_LIST_MAX_BYTES);
  return result.code === 0 && result.stdout ? result.stdout : null;
}

export async function listProcesses(): Promise<string | null> {
  const [args, programs] = await Promise.all([processColumn('args'), processColumn('comm')]);
  return args === null || programs === null ? null : `${args}\n${programs}`;
}

export function namesFolder(processes: string, folder: string): boolean {
  let at = processes.indexOf(folder);
  while (at >= 0) {
    if (PATH_ENDS.has(processes[at + folder.length])) return true;
    at = processes.indexOf(folder, at + 1);
  }
  return false;
}

export function folderUse(db: Queryable, processes: ListProcesses): SweepInput['inUse'] {
  return async (registryId, folder) => {
    if (await registryAgentRunsActive(db, registryId)) return true;
    const real = await realpath(folder).catch(() => folder);
    const running = await processes().catch(() => null);
    if (running === null) return true;
    return namesFolder(running, folder) || namesFolder(running, real);
  };
}
