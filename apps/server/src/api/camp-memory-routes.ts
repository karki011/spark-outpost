import { Router } from 'express';
import { campMemoryActionSchema } from '@spark-outpost/contracts';
import { campList, campMemory, CampChanged } from '../memory/camp/service.ts';
import { CampReadTimeout } from '../memory/camp/verify.ts';
import type { Db } from '../persistence/db.ts';
import { paramId, parseBody } from './validation.ts';

export function campMemoryRoutes({ db, workspaceId }: { db: Db; workspaceId: string }) {
  const router = Router();
  router.get('/memory/camps', async (_req, res) => {
    res.json(await campList(db, workspaceId));
  });
  router
    .route('/memory/camps/:id')
    .get(async (req, res) => {
      const view = await campMemory(db, workspaceId, paramId(req));
      if (!view) res.status(404).json({ error: 'Camp not found.' });
      else res.json(view);
    })
    .post(async (req, res) => {
      try {
        const view = await campMemory(
          db,
          workspaceId,
          paramId(req),
          parseBody(campMemoryActionSchema, req),
        );
        if (!view) res.status(404).json({ error: 'Camp not found.' });
        else res.json(view);
      } catch (error) {
        if (error instanceof CampReadTimeout) {
          res
            .status(503)
            .json({
              error: 'The camp took too long to check. Your choices are unchanged. Try again.',
            });
          return;
        }
        if (!(error instanceof CampChanged)) throw error;
        res.status(409).json({ error: 'Camp lessons changed. Check again before saving.' });
      }
    });
  return router;
}
