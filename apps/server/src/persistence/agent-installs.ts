import {
  agentInstallFailureSchema,
  agentInstallTestSchema,
  type AgentInstall,
  type AgentInstallFailure,
  type AgentInstallKind,
  type AgentInstallState,
  type AgentInstallStep,
  type AgentInstallTest,
} from '@spark-outpost/contracts';
import { installPlanSchema, type InstallPlan } from '../custom-agents/install/plan-schema.ts';
import type { Queryable } from './db.ts';
import { newId } from './ids.ts';

const ACTIVE = `('starting', 'downloading', 'checking', 'unpacking', 'testing')`;

const BEFORE: Record<Exclude<AgentInstallStep, 'starting'>, readonly AgentInstallStep[]> = {
  downloading: ['starting'],
  checking: ['downloading'],
  unpacking: ['checking'],
  testing: ['starting', 'unpacking'],
};

interface AgentInstallRow {
  id: string;
  kind: AgentInstallKind;
  registry_id: string;
  agent_id: string | null;
  plan: unknown;
  state: AgentInstallState;
  folder: string | null;
  received_bytes: string;
  total_bytes: string | null;
  failure: unknown;
  test: unknown;
  created_at: Date;
  finished_at: Date | null;
}

const COLUMNS = `id, kind, registry_id, agent_id, plan, state, folder, received_bytes, total_bytes,
  failure, test, created_at, finished_at`;

export interface StoredInstall {
  install: AgentInstall;
  plan: InstallPlan;
  folder: string | null;
}

function toStoredInstall(row: AgentInstallRow): StoredInstall {
  const plan = installPlanSchema.parse(row.plan);
  return {
    plan,
    folder: row.folder,
    install: {
      id: row.id,
      kind: row.kind,
      registryId: row.registry_id,
      name: plan.name,
      version: plan.version,
      method: plan.method,
      agentId: row.agent_id,
      state: row.state,
      receivedBytes: Number(row.received_bytes),
      totalBytes: row.total_bytes === null ? null : Number(row.total_bytes),
      failure: row.failure === null ? null : agentInstallFailureSchema.parse(row.failure),
      test: row.test === null ? null : agentInstallTestSchema.parse(row.test),
      startedAt: row.created_at.toISOString(),
      finishedAt: row.finished_at?.toISOString() ?? null,
    },
  };
}

async function one(
  db: Queryable,
  sql: string,
  values: readonly unknown[],
): Promise<StoredInstall | null> {
  const { rows } = await db.query<AgentInstallRow>(sql, [...values]);
  return rows[0] ? toStoredInstall(rows[0]) : null;
}

export interface NewAgentInstall {
  kind: AgentInstallKind;
  plan: InstallPlan;
  agentId: string | null;
  icon: Buffer | null;
}

export async function createAgentInstall(
  db: Queryable,
  workspaceId: string,
  { kind, plan, agentId, icon }: NewAgentInstall,
): Promise<{ stored: StoredInstall; created: boolean }> {
  for (;;) {
    const created = await one(
      db,
      `INSERT INTO agent_installs (id, workspace_id, kind, registry_id, agent_id, plan, icon)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (workspace_id, registry_id) WHERE state IN ${ACTIVE} DO NOTHING
       RETURNING ${COLUMNS}`,
      [newId(), workspaceId, kind, plan.registryId, agentId, JSON.stringify(plan), icon],
    );
    if (created) return { stored: created, created: true };
    const active = await one(
      db,
      `SELECT ${COLUMNS} FROM agent_installs
       WHERE workspace_id = $1 AND registry_id = $2 AND state IN ${ACTIVE}`,
      [workspaceId, plan.registryId],
    );
    if (active) return { stored: active, created: false };
  }
}

export function getAgentInstall(
  db: Queryable,
  workspaceId: string,
  id: string,
): Promise<StoredInstall | null> {
  return one(db, `SELECT ${COLUMNS} FROM agent_installs WHERE workspace_id = $1 AND id = $2`, [
    workspaceId,
    id,
  ]);
}

export async function listAgentInstalls(
  db: Queryable,
  workspaceId: string,
): Promise<AgentInstall[]> {
  const { rows } = await db.query<AgentInstallRow>(
    `SELECT DISTINCT ON (registry_id) ${COLUMNS} FROM agent_installs
     WHERE workspace_id = $1 ORDER BY registry_id, created_at DESC, id DESC`,
    [workspaceId],
  );
  return rows.map((row) => toStoredInstall(row).install);
}

export function advanceAgentInstall(
  db: Queryable,
  id: string,
  to: Exclude<AgentInstallStep, 'starting'>,
  folder: string | null = null,
): Promise<StoredInstall | null> {
  return one(
    db,
    `UPDATE agent_installs SET state = $2, folder = COALESCE($3, folder)
     WHERE id = $1 AND state = ANY($4) RETURNING ${COLUMNS}`,
    [id, to, folder, [...BEFORE[to]]],
  );
}

export async function saveInstallProgress(
  db: Queryable,
  id: string,
  receivedBytes: number,
  totalBytes: number | null,
): Promise<boolean> {
  const { rowCount } = await db.query(
    `UPDATE agent_installs SET received_bytes = $2, total_bytes = $3
     WHERE id = $1 AND state = 'downloading'`,
    [id, receivedBytes, totalBytes],
  );
  return (rowCount ?? 0) > 0;
}

export function failAgentInstall(
  db: Queryable,
  id: string,
  failure: AgentInstallFailure,
  test: AgentInstallTest | null = null,
): Promise<StoredInstall | null> {
  return one(
    db,
    `UPDATE agent_installs SET state = 'failed', failure = $2, test = $3, finished_at = now()
     WHERE id = $1 AND state IN ${ACTIVE} RETURNING ${COLUMNS}`,
    [id, JSON.stringify(failure), test ? JSON.stringify(test) : null],
  );
}

export async function cancelAgentInstall(
  db: Queryable,
  workspaceId: string,
  id: string,
): Promise<StoredInstall | null> {
  const cancelled = await one(
    db,
    `UPDATE agent_installs SET state = 'cancelled', finished_at = now()
     WHERE workspace_id = $1 AND id = $2 AND state IN ${ACTIVE} RETURNING ${COLUMNS}`,
    [workspaceId, id],
  );
  return cancelled ?? getAgentInstall(db, workspaceId, id);
}

export async function dismissAgentInstall(
  db: Queryable,
  workspaceId: string,
  id: string,
): Promise<boolean> {
  const { rowCount } = await db.query(
    `DELETE FROM agent_installs WHERE workspace_id = $1 AND registry_id = (
       SELECT registry_id FROM agent_installs WHERE workspace_id = $1 AND id = $2
         AND state NOT IN ${ACTIVE}
     ) AND state NOT IN ${ACTIVE}`,
    [workspaceId, id],
  );
  return (rowCount ?? 0) > 0;
}

export async function interruptAgentInstalls(
  db: Queryable,
  workspaceId: string,
  message: string,
): Promise<number> {
  const { rowCount } = await db.query(
    `UPDATE agent_installs SET state = 'failed', finished_at = now(),
       failure = jsonb_build_object('step', state, 'reason', 'interrupted', 'message', $2::text)
     WHERE workspace_id = $1 AND state IN ${ACTIVE}`,
    [workspaceId, message],
  );
  return rowCount ?? 0;
}
