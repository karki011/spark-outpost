import { Router, type Response } from 'express';
import {
  acceptMemorySuggestionSchema,
  memorySuggestionsSettingSchema,
} from '@spark-outpost/contracts';
import { MemoryOperationExpiredError, MemoryOperationReusedError } from '../memory/command.ts';
import {
  MemorySuggestionsOffError,
  memorySuggestionsState,
  offerDismissedAgain,
  reopenReview,
  setMemorySuggestions,
} from '../memory/review/service.ts';
import { StaleSuggestionError } from '../memory/review/replace.ts';
import { acceptSuggestion, dismissSuggestion } from '../memory/review/suggestions.ts';
import type { Db } from '../persistence/db.ts';
import { memoryReviewSetting } from '../persistence/memory-review.ts';
import { advanceSuggestions } from '../suggestions/service.ts';
import { paramId, parseBody } from './validation.ts';

export interface MemorySuggestionRouteDeps {
  db: Db;
  workspaceId: string;
}

const GONE = 'That suggestion is no longer waiting.';

export function memorySuggestionRoutes({ db, workspaceId }: MemorySuggestionRouteDeps): Router {
  const router = Router();

  const state = async (res: Response) => {
    res.json(await memorySuggestionsState(db, workspaceId));
  };

  const refused = (res: Response, error: unknown) => {
    const known =
      error instanceof MemorySuggestionsOffError ||
      error instanceof MemoryOperationReusedError ||
      error instanceof MemoryOperationExpiredError ||
      error instanceof StaleSuggestionError;
    if (!known) throw error;
    res.status(409).json({ error: error.message });
  };

  const review = () =>
    advanceSuggestions(db, workspaceId, false).catch((error: unknown) =>
      console.error('Could not start the memory review', error),
    );

  const whileOn = async (res: Response) => {
    if ((await memoryReviewSetting(db, workspaceId)).enabled) return true;
    refused(res, new MemorySuggestionsOffError());
    return false;
  };

  router.get('/memory/suggestions', async (_req, res) => {
    await state(res);
  });

  router.put('/memory/suggestions/setting', async (req, res) => {
    const { enabled } = parseBody(memorySuggestionsSettingSchema, req);
    try {
      await setMemorySuggestions(db, workspaceId, enabled);
    } catch (error) {
      refused(res, error);
      return;
    }
    if (enabled) await review();
    await state(res);
  });

  router.post('/memory/suggestions/review', async (_req, res) => {
    try {
      await reopenReview(db, workspaceId);
    } catch (error) {
      refused(res, error);
      return;
    }
    await review();
    await state(res);
  });

  router.post('/memory/suggestions/:id/accept', async (req, res) => {
    if (!(await whileOn(res))) return;
    const input = parseBody(acceptMemorySuggestionSchema, req);
    try {
      const result = await acceptSuggestion(db, workspaceId, paramId(req), input, new Date());
      if (!result) {
        res.status(404).json({ error: GONE });
        return;
      }
      res.json({ result, state: await memorySuggestionsState(db, workspaceId) });
    } catch (error) {
      refused(res, error);
    }
  });

  router.post('/memory/suggestions/:id/dismiss', async (req, res) => {
    if (!(await whileOn(res))) return;
    if (!(await dismissSuggestion(db, workspaceId, paramId(req), new Date()))) {
      res.status(404).json({ error: GONE });
      return;
    }
    await state(res);
  });

  router.delete('/memory/suggestions/dismissed', async (_req, res) => {
    await offerDismissedAgain(db, workspaceId);
    await state(res);
  });

  return router;
}
