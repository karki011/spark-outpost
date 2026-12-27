import {
  displayPasscode,
  type ArtifactShare,
  type ShareArtifactAction,
} from '@spark-outpost/contracts';
import { ShareDocumentError } from '../../artifacts/share-document.ts';
import {
  SHARE_TIMEOUT_MS,
  ShareServiceError,
  type ShareService,
} from '../../artifacts/share-service.ts';
import { shareTarget, storedUploadKey, type ShareTarget } from '../../artifacts/share-target.ts';
import {
  AlreadySharedError,
  createShare,
  ShareRefusedError,
  type ShareDeps,
} from '../../artifacts/shares.ts';
import { findVersion, type StoredVersion } from '../../artifacts/store.ts';
import { SparkToolError, type SparkToolContext } from '../tool.ts';
import type { Performed } from './performed.ts';

export const SHARING_NOT_SET_UP =
  'Sharing is not set up: this build has no share service and no Cloudflare account is connected. The user connects one in Settings → Integrations → Connectors → Cloudflare.';
export const SHARED_WITHOUT_PASSCODE =
  'This version is already shared with a link that has no passcode, so nothing changed and no passcode protects it. The user stops sharing it in the artifact pane; then share again for a passcode.';
const TARGET_CHANGED =
  'Where artifacts are shared from changed since this was asked. Call share again.';
const NO_UPLOAD_KEY =
  'Spark can’t read the share service’s upload key from the keychain. The user connects Cloudflare again in Settings.';

function shareService(context: SparkToolContext): ShareService {
  return {
    origin: context.deps.shareOrigin ?? null,
    fetch: context.deps.fetch,
    timeoutMs: SHARE_TIMEOUT_MS,
  };
}

export async function agentShareTarget(context: SparkToolContext): Promise<ShareTarget> {
  const target = await shareTarget(
    context.deps.db,
    context.scope.workspaceId,
    context.deps.shareOrigin ?? null,
  );
  if (!target || !context.deps.chatFolders) throw new SparkToolError(SHARING_NOT_SET_UP);
  return target;
}

async function shareDeps(context: SparkToolContext, action: ShareArtifactAction) {
  const target = await agentShareTarget(context);
  if (new URL(target.origin).host !== action.host || !target.days.includes(action.expiresInDays)) {
    throw new SparkToolError(TARGET_CHANGED);
  }
  const uploadKey = target.service === 'own' ? await storedUploadKey(context.deps.secrets) : null;
  if (target.service === 'own' && !uploadKey) throw new SparkToolError(NO_UPLOAD_KEY);
  const deps: ShareDeps = {
    db: context.deps.db,
    secrets: context.deps.secrets,
    service: shareService(context),
    origin: target.origin,
    uploadKey,
    chatFolders: context.deps.chatFolders!,
  };
  return deps;
}

async function sharedVersion(
  context: SparkToolContext,
  action: ShareArtifactAction,
): Promise<StoredVersion> {
  const stored = await findVersion(context.deps.db, action.artifactId, action.version);
  const own = stored?.conversationId === context.scope.conversationId;
  if (!stored || !own || !stored.published || stored.sha256 !== action.sha256) {
    throw new SparkToolError('That artifact version is not shown in this chat.');
  }
  return stored;
}

function endDay(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { dateStyle: 'long' });
}

function alreadyShared(action: ShareArtifactAction, share: ArtifactShare): Performed {
  if (action.passcode && !share.hasPasscode) throw new SparkToolError(SHARED_WITHOUT_PASSCODE);
  const protection = share.hasPasscode
    ? 'It needs a passcode Spark does not keep: the user has it, or stops sharing in the artifact pane to make a new link.'
    : 'Anyone with the link can open it; it has no passcode.';
  return {
    message: `${action.title} (version ${action.version}) was already shared until ${endDay(share.expiresAt)}. ${protection}`,
    url: share.url,
    output: {
      link: share.url,
      passcode: null,
      hasPasscode: share.hasPasscode,
      expiresAt: share.expiresAt,
      note: protection,
    },
  };
}

export async function performShareArtifact(
  context: SparkToolContext,
  action: ShareArtifactAction,
): Promise<Performed> {
  const stored = await sharedVersion(context, action);
  const deps = await shareDeps(context, action);
  try {
    const { share, passcode } = await createShare(deps, stored, {
      expiresInDays: action.expiresInDays,
      passcode: action.passcode,
    });
    const code = passcode ? displayPasscode(passcode) : null;
    return {
      message: `Shared ${action.title} (version ${action.version}) until ${endDay(share.expiresAt)}.${code ? ` Passcode ${code}.` : ''}`,
      url: share.url,
      output: { link: share.url, passcode: code, expiresAt: share.expiresAt },
    };
  } catch (error) {
    if (error instanceof AlreadySharedError) return alreadyShared(action, error.share);
    if (
      error instanceof ShareRefusedError ||
      error instanceof ShareServiceError ||
      error instanceof ShareDocumentError
    ) {
      throw new SparkToolError(error.message);
    }
    throw error;
  }
}
