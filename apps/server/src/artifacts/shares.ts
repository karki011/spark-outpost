import type { ArtifactShare, CreatedArtifactShare } from '@spark-outpost/contracts';
import { insertFinishedRunEntriesIn } from '../persistence/audit-log.ts';
import type { DbClient } from '../persistence/db.ts';
import { readVersionFile } from './files.ts';
import { shareDocument } from './share-document.ts';
import {
  createSubjectShare,
  ShareRefusedError,
  stopSubjectShare,
  type ShareAuditMethod,
  type ShareChoice,
  type ShareSubject,
  type StopDeps,
  type UploadDeps,
} from './share-engine.ts';
import { holdsSecret, ShareScrubError } from './share-scrub.ts';
import { artifactShareKey } from './share-store.ts';
import type { StoredVersion } from './store.ts';

export {
  AlreadySharedError,
  ShareRefusedError,
  takeDown,
  takeDownPending,
  type ShareChoice,
  type StopDeps,
} from './share-engine.ts';

export interface ShareDeps extends UploadDeps {
  chatFolders: string;
}

const HOLDS_SECRET =
  'This page holds a value from a secret file or a saved sign-in, so it was not shared. Ask the agent to remove it, then share the new version.';

const AUDIT_METHODS = {
  share: 'spark/artifact_share',
  unshare: 'spark/artifact_unshare',
} as const;

async function auditShare(
  client: DbClient,
  stored: StoredVersion,
  method: ShareAuditMethod,
  share: ArtifactShare,
): Promise<void> {
  const { rows } = await client.query<{ run_id: string | null }>(
    `SELECT COALESCE(v.run_id, (SELECT r.id FROM runs r WHERE r.conversation_id = $3
                                ORDER BY r.created_at DESC LIMIT 1)) AS run_id
     FROM artifact_page_versions v WHERE v.artifact_id = $1 AND v.version = $2`,
    [stored.artifactId, stored.version, stored.conversationId],
  );
  const runId = rows[0]?.run_id;
  if (!runId) return;
  const payload = {
    artifactId: stored.artifactId,
    version: stored.version,
    bytes: stored.bytes,
    sha256: stored.sha256,
    shareId: share.shareId,
    expiresAt: share.expiresAt,
    hasPasscode: share.hasPasscode,
  };
  await insertFinishedRunEntriesIn(client, runId, [
    {
      at: new Date(),
      direction: 'harness',
      kind: 'notification',
      method: AUDIT_METHODS[method],
      rpcId: null,
      sizeBytes: Buffer.byteLength(JSON.stringify(payload)),
      truncated: false,
      payload,
    },
  ]);
}

async function refuseSecrets(deps: ShareDeps, stored: StoredVersion, text: string) {
  const found = await holdsSecret(deps, stored.conversationId, text).catch((error: unknown) => {
    if (error instanceof ShareScrubError) throw new ShareRefusedError(error.message);
    throw error;
  });
  if (found) throw new ShareRefusedError(HOLDS_SECRET);
}

function artifactSubject(
  stored: StoredVersion,
  deps: ShareDeps | null,
): ShareSubject<ArtifactShare> {
  return {
    key: artifactShareKey(stored.artifactId, stored.version),
    noun: 'version',
    present: (share) => ({ ...share, version: stored.version }),
    page: async () => {
      if (!deps) throw new ShareRefusedError('This version could not be read.');
      const text = await readVersionFile(deps.chatFolders, stored);
      if (text === null) throw new ShareRefusedError('This version could not be read.');
      await refuseSecrets(deps, stored, text);
      return { title: stored.title, html: shareDocument(stored.kind, stored.title, text) };
    },
    holdIfPresent: async (client) => {
      const { rowCount } = await client.query(
        `SELECT 1 FROM artifact_page_versions WHERE artifact_id = $1 AND version = $2
         FOR SHARE`,
        [stored.artifactId, stored.version],
      );
      return rowCount === 1;
    },
    audit: (client, method, share) => auditShare(client, stored, method, share),
  };
}

export function createShare(
  deps: ShareDeps,
  stored: StoredVersion,
  choice: ShareChoice,
): Promise<CreatedArtifactShare> {
  return createSubjectShare(deps, artifactSubject(stored, deps), choice);
}

export function stopShare(deps: StopDeps, stored: StoredVersion): Promise<boolean> {
  return stopSubjectShare(deps, artifactSubject(stored, null));
}
