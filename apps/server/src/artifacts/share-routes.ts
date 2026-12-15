import { Router, type Request, type Response } from 'express';
import {
  createArtifactShareRequestSchema,
  type ArtifactShareStatus,
  type CreateArtifactShareRequest,
} from '@spark-outpost/contracts';
import { parseBody } from '../api/validation.ts';
import type { Db } from '../persistence/db.ts';
import type { SecretStore } from '../setup/secrets.ts';
import { ShareDocumentError } from './share-document.ts';
import { AlreadySharedError, ShareRefusedError, type UploadDeps } from './share-engine.ts';
import { ShareServiceError, type ShareService } from './share-service.ts';
import { liveShare } from './share-store.ts';
import { shareTarget, storedUploadKey, type ShareTarget } from './share-target.ts';
import { shownVersion } from './routes.ts';
import { createShare, stopShare, type StopDeps } from './shares.ts';
import type { StoredVersion } from './store.ts';

export interface ShareRouteDeps {
  db: Db;
  workspaceId: string;
  secrets: SecretStore;
  chatFolders?: string;
  shareService?: ShareService | null;
}

export const SHARING_UNAVAILABLE = 'Sharing is not set up in this build of Spark.';
const HOSTED_DAYS =
  'Links from Spark’s shared service last 1 day. Connect your own Cloudflare account for 7 days.';
const DAYS_REFUSED = 'This share service doesn’t allow a link that long. Pick a shorter time.';
const TARGET_CHANGED = 'Where this page is shared from has changed. Check it and try again.';
const NO_UPLOAD_KEY =
  'Spark can’t read your share service’s upload key from the keychain. Connect Cloudflare again in Settings.';

export function shareFailed(res: Response, error: unknown): void {
  if (error instanceof AlreadySharedError) {
    res.status(409).json({ error: error.message, share: error.share });
  } else if (error instanceof ShareServiceError) {
    res.status(502).json({ error: error.message });
  } else if (error instanceof ShareDocumentError || error instanceof ShareRefusedError) {
    res.status(409).json({ error: error.message });
  } else {
    throw error;
  }
}

export interface ShareRouting {
  stopDeps: StopDeps | null;
  target: () => Promise<ShareTarget | null>;
  status: <T>(share: T | null) => Promise<{
    available: boolean;
    service: ShareTarget['service'] | null;
    host: string | null;
    days: number[];
    share: T | null;
  }>;
  uploadDeps: (res: Response, choice: CreateArtifactShareRequest) => Promise<UploadDeps | null>;
}

export function shareRouting({
  db,
  workspaceId,
  secrets,
  chatFolders,
  shareService,
}: ShareRouteDeps): ShareRouting {
  const stopDeps: StopDeps | null = shareService ? { db, secrets, service: shareService } : null;

  const target = async (): Promise<ShareTarget | null> =>
    stopDeps && chatFolders ? shareTarget(db, workspaceId, stopDeps.service.origin) : null;

  const status: ShareRouting['status'] = async (share) => {
    const to = await target();
    return {
      available: to !== null,
      service: to?.service ?? null,
      host: to ? new URL(to.origin).host : null,
      days: to ? [...to.days] : [],
      share,
    };
  };

  const uploadDeps: ShareRouting['uploadDeps'] = async (res, choice) => {
    const to = await target();
    if (!to || !stopDeps) {
      res.status(503).json({ error: SHARING_UNAVAILABLE });
      return null;
    }
    const host = new URL(to.origin).host;
    const moved =
      (choice.service !== undefined && choice.service !== to.service) ||
      (choice.host !== undefined && choice.host !== host);
    if (moved) {
      res.status(409).json({ error: TARGET_CHANGED });
      return null;
    }
    if (!to.days.includes(choice.expiresInDays)) {
      res.status(400).json({ error: to.service === 'hosted' ? HOSTED_DAYS : DAYS_REFUSED });
      return null;
    }
    const uploadKey = to.service === 'own' ? await storedUploadKey(secrets) : null;
    if (to.service === 'own' && !uploadKey) {
      res.status(409).json({ error: NO_UPLOAD_KEY });
      return null;
    }
    return { ...stopDeps, origin: to.origin, uploadKey };
  };

  return { stopDeps, target, status, uploadDeps };
}

export function artifactShareRoutes(deps: ShareRouteDeps): Router {
  const { db, workspaceId, chatFolders } = deps;
  const router = Router();
  const routing = shareRouting(deps);

  const shown = async (req: Request, res: Response): Promise<StoredVersion | null> => {
    const stored = await shownVersion(db, workspaceId, req);
    if (!stored) res.status(404).json({ error: 'Artifact not found.' });
    return stored;
  };

  router.get('/artifacts/:id/versions/:version/share', async (req, res) => {
    const stored = await shown(req, res);
    if (!stored) return;
    const status: ArtifactShareStatus = await routing.status(
      await liveShare(db, stored.artifactId, stored.version),
    );
    res.set('Cache-Control', 'no-store').json(status);
  });

  router.post('/artifacts/:id/versions/:version/share', async (req, res) => {
    const choice = parseBody(createArtifactShareRequestSchema, req);
    const upload = await routing.uploadDeps(res, choice);
    if (!upload || !chatFolders) return;
    const stored = await shown(req, res);
    if (!stored) return;
    const { expiresInDays, passcode, theme } = choice;
    try {
      const created = await createShare({ ...upload, chatFolders }, stored, {
        expiresInDays,
        passcode,
        theme,
      });
      res.set('Cache-Control', 'no-store').status(201).json(created);
    } catch (error) {
      shareFailed(res, error);
    }
  });

  router.delete('/artifacts/:id/versions/:version/share', async (req, res) => {
    if (!routing.stopDeps) {
      res.status(503).json({ error: SHARING_UNAVAILABLE });
      return;
    }
    const stored = await shown(req, res);
    if (!stored) return;
    try {
      await stopShare(routing.stopDeps, stored);
      res.status(204).end();
    } catch (error) {
      shareFailed(res, error);
    }
  });

  return router;
}
