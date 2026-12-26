import { Router } from 'express';
import {
  dismissSuggestedRequestSchema,
  keepSuggestedRequestSchema,
} from '@spark-outpost/contracts';
import { MemoryOperationExpiredError, MemoryOperationReusedError } from '../memory/command.ts';
import { dismissSuggested, keepSuggested } from '../memory/suggested/decide.ts';
import { aboutMeSuggested } from '../memory/suggested/store.ts';
import type { Db } from '../persistence/db.ts';
import { paramId, parseBody } from './validation.ts';

const GONE = 'That suggestion is no longer waiting.';

export function memorySuggestedRoutes({ db, workspaceId }: { db: Db; workspaceId: string }) {
  const router = Router();

  router.get('/memory/suggested/about-me', async (_req, res) => {
    res.json({ suggested: await aboutMeSuggested(db, workspaceId, new Date()) });
  });

  router.post('/memory/suggested/:id/keep', async (req, res) => {
    const { operationId, campId } = parseBody(keepSuggestedRequestSchema, req);
    try {
      const seen = { id: paramId(req), campId };
      const result = await keepSuggested(db, workspaceId, seen, operationId, new Date());
      if (result) res.json({ result });
      else res.status(404).json({ error: GONE });
    } catch (error) {
      const refused =
        error instanceof MemoryOperationReusedError || error instanceof MemoryOperationExpiredError;
      if (!refused) throw error;
      res.status(409).json({ error: error.message });
    }
  });

  router.post('/memory/suggested/:id/dismiss', async (req, res) => {
    const { campId } = parseBody(dismissSuggestedRequestSchema, req);
    if (await dismissSuggested(db, workspaceId, { id: paramId(req), campId }, new Date()))
      res.json({ dismissed: true });
    else res.status(404).json({ error: GONE });
  });

  return router;
}
