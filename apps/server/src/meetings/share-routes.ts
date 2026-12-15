import { Router, type Request, type Response } from 'express';
import {
  createArtifactShareRequestSchema,
  type Meeting,
  type MeetingShareStatus,
} from '@spark-outpost/contracts';
import { paramId, parseBody } from '../api/validation.ts';
import {
  shareFailed,
  shareRouting,
  SHARING_UNAVAILABLE,
  type ShareRouteDeps,
} from '../artifacts/share-routes.ts';
import { liveShareAt, meetingShareKey } from '../artifacts/share-store.ts';
import { shareMeeting, stopSharingMeeting } from './share.ts';
import { getMeeting } from './store.ts';

export function meetingShareRoutes(deps: ShareRouteDeps): Router {
  const { db, workspaceId } = deps;
  const router = Router();
  const routing = shareRouting(deps);

  const found = async (req: Request, res: Response): Promise<Meeting | null> => {
    const meeting = await getMeeting(db, workspaceId, paramId(req));
    if (!meeting) res.status(404).json({ error: 'Meeting not found.' });
    return meeting;
  };

  router.get('/meetings/:id/share', async (req, res) => {
    const meeting = await found(req, res);
    if (!meeting) return;
    const status: MeetingShareStatus = await routing.status(
      await liveShareAt(db, meetingShareKey(meeting.id)),
    );
    res.set('Cache-Control', 'no-store').json(status);
  });

  router.post('/meetings/:id/share', async (req, res) => {
    const choice = parseBody(createArtifactShareRequestSchema, req);
    const upload = await routing.uploadDeps(res, choice);
    if (!upload) return;
    const meeting = await found(req, res);
    if (!meeting) return;
    const { expiresInDays, passcode, theme } = choice;
    try {
      const created = await shareMeeting(upload, meeting, { expiresInDays, passcode, theme });
      res.set('Cache-Control', 'no-store').status(201).json(created);
    } catch (error) {
      shareFailed(res, error);
    }
  });

  router.delete('/meetings/:id/share', async (req, res) => {
    if (!routing.stopDeps) {
      res.status(503).json({ error: SHARING_UNAVAILABLE });
      return;
    }
    const meeting = await found(req, res);
    if (!meeting) return;
    try {
      await stopSharingMeeting(routing.stopDeps, meeting);
      res.status(204).end();
    } catch (error) {
      shareFailed(res, error);
    }
  });

  return router;
}
