import { Router } from 'express';
import { phrasesQuerySchema } from '@spark-outpost/contracts';
import { parseQuery } from '../api/validation.ts';
import type { Db } from '../persistence/db.ts';
import { typedPhrases } from './phrases.ts';

export interface PhraseRouteDeps {
  db: Db;
  workspaceId: string;
}

export function phraseRoutes({ db, workspaceId }: PhraseRouteDeps): Router {
  const router = Router();
  router.get('/composer/phrases', async (req, res) => {
    const { conversationId, projectIds } = parseQuery(phrasesQuerySchema, req);
    res.json({ phrases: await typedPhrases(db, workspaceId, conversationId, projectIds) });
  });
  return router;
}
