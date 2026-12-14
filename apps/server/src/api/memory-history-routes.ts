import { Router, type Response } from 'express';
import {
  memoryHistoryRangeSchema,
  memoryHistorySettingSchema,
  memoryPreviewChoiceSchema,
} from '@spark-outpost/contracts';
import {
  MemoryHistoryOffError,
  clearPreview,
  memoryHistoryState,
  memoryInventory,
  resumePreview,
  setMemoryHistory,
  startPreview,
  stopPreview,
} from '../memory/history/service.ts';
import type { Db } from '../persistence/db.ts';
import { advanceSuggestions } from '../suggestions/service.ts';
import { parseBody } from './validation.ts';

export interface MemoryHistoryRouteDeps {
  db: Db;
  workspaceId: string;
}

export function memoryHistoryRoutes({ db, workspaceId }: MemoryHistoryRouteDeps): Router {
  const router = Router();

  const state = async (res: Response) => {
    res.json(await memoryHistoryState(db, workspaceId));
  };

  const read = async (res: Response, change: () => Promise<void>) => {
    try {
      await change();
    } catch (error) {
      if (!(error instanceof MemoryHistoryOffError)) throw error;
      res.status(409).json({ error: error.message });
      return;
    }
    await advanceSuggestions(db, workspaceId, false).catch((error: unknown) =>
      console.error('Could not start reading past chats for the memory preview', error),
    );
    await state(res);
  };

  router.get('/memory/history', async (_req, res) => {
    await state(res);
  });

  router.put('/memory/history/setting', async (req, res) => {
    const { enabled } = parseBody(memoryHistorySettingSchema, req);
    await setMemoryHistory(db, workspaceId, enabled);
    await state(res);
  });

  router.get('/memory/history/inventory', async (req, res) => {
    const range = memoryHistoryRangeSchema.safeParse(req.query.range);
    if (!range.success) {
      res.status(400).json({ error: 'Pick a range of past chats.' });
      return;
    }
    const includeArchived = req.query.archived === 'true';
    res.json(await memoryInventory(db, workspaceId, { range: range.data, includeArchived }));
  });

  router.post('/memory/history/preview', async (req, res) => {
    const choice = parseBody(memoryPreviewChoiceSchema, req);
    await read(res, () => startPreview(db, workspaceId, choice));
  });

  router.post('/memory/history/preview/stop', async (_req, res) => {
    await stopPreview(db, workspaceId);
    await state(res);
  });

  router.post('/memory/history/preview/resume', async (_req, res) => {
    await read(res, () => resumePreview(db, workspaceId));
  });

  router.delete('/memory/history/preview', async (_req, res) => {
    await clearPreview(db, workspaceId);
    await state(res);
  });

  return router;
}
