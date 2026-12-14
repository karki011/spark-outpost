import { Router, type Response } from 'express';
import { keepMemoryLearnedSchema, memoryLearningSettingSchema } from '@spark-outpost/contracts';
import { MemoryOperationExpiredError, MemoryOperationReusedError } from '../memory/command.ts';
import { removeAllLearned, removeLearned } from '../memory/learned/entries.ts';
import { keepLearned } from '../memory/learned/keep.ts';
import {
  MemoryLearningRefusedError,
  memoryLearningState,
  setMemoryLearning,
} from '../memory/learned/service.ts';
import type { Db } from '../persistence/db.ts';
import { paramId, parseBody } from './validation.ts';

export interface MemoryLearningRouteDeps {
  db: Db;
  workspaceId: string;
}

const GONE = 'That learned line is gone.';

export function memoryLearningRoutes({ db, workspaceId }: MemoryLearningRouteDeps): Router {
  const router = Router();

  const state = async (res: Response) => {
    res.json(await memoryLearningState(db, workspaceId));
  };

  const refused = (res: Response, error: unknown) => {
    const known =
      error instanceof MemoryLearningRefusedError ||
      error instanceof MemoryOperationReusedError ||
      error instanceof MemoryOperationExpiredError;
    if (!known) throw error;
    res.status(409).json({ error: error.message });
  };

  router.get('/memory/learning', async (_req, res) => {
    await state(res);
  });

  router.put('/memory/learning/setting', async (req, res) => {
    const choice = parseBody(memoryLearningSettingSchema, req);
    try {
      await setMemoryLearning(db, workspaceId, choice);
    } catch (error) {
      refused(res, error);
      return;
    }
    await state(res);
  });

  router.post('/memory/learning/:id/keep', async (req, res) => {
    const input = parseBody(keepMemoryLearnedSchema, req);
    try {
      const result = await keepLearned(db, workspaceId, paramId(req), input);
      if (!result) {
        res.status(404).json({ error: GONE });
        return;
      }
      res.json({ result, state: await memoryLearningState(db, workspaceId) });
    } catch (error) {
      refused(res, error);
    }
  });

  router.delete('/memory/learning/:id', async (req, res) => {
    if (!(await removeLearned(db, workspaceId, paramId(req)))) {
      res.status(404).json({ error: GONE });
      return;
    }
    await state(res);
  });

  router.delete('/memory/learning', async (_req, res) => {
    await removeAllLearned(db, workspaceId);
    await state(res);
  });

  return router;
}
