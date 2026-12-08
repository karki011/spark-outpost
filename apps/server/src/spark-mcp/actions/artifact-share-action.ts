import { displayPasscode, type ShareArtifactAction } from '@spark-outpost/contracts';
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
  'Sharing is not set up: this build has no share service and no Cloudflare account is connected. The user connects one in Settings → Connectors → Cloudflare.';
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
    if (error instanceof AlreadySharedError) {
      return {
        message: `${action.title} (version ${action.version}) was already shared until ${endDay(error.share.expiresAt)}.`,
        url: error.share.url,
        output: {
          link: error.share.url,
          passcode: null,
          expiresAt: error.share.expiresAt,
          note: error.share.hasPasscode
            ? 'This version was already shared with a passcode Spark does not keep. The user has it, or stops sharing in the artifact pane to make a new link.'
            : 'This version was already shared; this is its link.',
        },
      };
    }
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
