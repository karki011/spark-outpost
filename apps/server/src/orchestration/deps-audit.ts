import path from 'node:path';
import { insertFinishedRunEntries, insertProtocolEntries } from '../persistence/audit-log.ts';
import type { ProtocolEntry } from '../audit/protocol-entry.ts';
import type { Db } from '../persistence/db.ts';
import { LeaseLostError } from '../run-store/run-store.ts';
import type { Lease } from '../persistence/jobs.ts';
import type { DepsEnded } from '../projects/dependency-jobs.ts';
import { DEPS_INSTALL_LIMIT_MS, type DepsPrep } from '../projects/worktree-deps.ts';

export function installingNote(command: string): string {
  return `Installing dependencies in this chat’s copy, because its lockfile differs from your checkout: \`${command}\`.`;
}

export const PREPARING_NOTE = `Spark is still preparing this worktree’s dependencies (node_modules) in the background. Read and edit files as usual and do not install them yourself. If a check, test or build fails because a package or command is missing, wait a few seconds and run it again; install them only if they are still missing after ${DEPS_INSTALL_LIMIT_MS / 60_000} minutes.`;

export function depsNote(prep: DepsPrep | null): string | null {
  if (!prep) return null;
  if (prep.stale) return prep.note;
  if (prep.method !== 'install') return null;
  return `Dependencies were installed to match this copy’s lockfile (${Math.round(prep.durationMs / 1000)} s).`;
}

function prepEntries(prep: DepsPrep, copy: string): ProtocolEntry[] {
  const payload = {
    copy: path.basename(copy),
    method: prep.method,
    lockfileMatched: prep.lockfileMatched,
    outcome: prep.stale ? 'out_of_date' : prep.method === 'skipped' ? 'skipped' : 'prepared',
    durationMs: prep.durationMs,
    note: prep.note,
  };
  return [
    {
      at: new Date(),
      direction: 'harness',
      kind: 'check',
      method: 'deps/prepare',
      rpcId: null,
      sizeBytes: Buffer.byteLength(JSON.stringify(payload)),
      truncated: false,
      payload,
    },
  ];
}

export async function auditDepsPrep(
  db: Db,
  lease: Lease,
  prep: DepsPrep,
  copy: string,
): Promise<void> {
  const entries = prepEntries(prep, copy);
  await insertProtocolEntries(db, lease, entries).catch((error: unknown) => {
    if (!(error instanceof LeaseLostError)) throw error;
    return insertFinishedRunEntries(db, lease.runId, entries);
  });
}

export async function auditDepsPrepOutsideTurn(
  db: Db,
  runId: string,
  prep: DepsPrep,
  copy: string,
): Promise<void> {
  await insertFinishedRunEntries(db, runId, prepEntries(prep, copy));
}

export function preparedLine({ owner, outcome, method, ms }: DepsEnded): string {
  return `Chat dependencies copy=${path.basename(owner)} outcome=${outcome} method=${method ?? 'none'} total_ms=${Math.round(ms)}`;
}
