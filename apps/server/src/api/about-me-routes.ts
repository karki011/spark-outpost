import { Router, type Response } from 'express';
import {
  ABOUT_ME_MAX_CHARS,
  addAboutMeLineRequestSchema,
  editAboutMeLineRequestSchema,
  removeAboutMeLineQuerySchema,
} from '@spark-outpost/contracts';
import { addLine, editLine, removeLine } from '../about-me/store.ts';
import { aboutMeView } from '../about-me/view.ts';
import { withTransaction, type Db } from '../persistence/db.ts';
import { paramId, parseBody, parseQuery } from './validation.ts';

export interface AboutMeRouteDeps {
  db: Db;
  workspaceId: string;
}

const REFUSALS = {
  duplicate: 'About me already has this line.',
  full: `About me is full. It holds ${ABOUT_ME_MAX_CHARS.toLocaleString('en-US')} characters; remove a line to add another.`,
  secret: 'This looks like a password, key or token. About me does not keep secrets.',
  forgotten: 'You removed this line before.',
} as const;

const NOT_FOUND = 'This About me line no longer exists.';

export function aboutMeRoutes(deps: AboutMeRouteDeps): Router {
  const router = Router();
  const { db, workspaceId } = deps;

  const sendView = async (res: Response, status = 200) => {
    res.status(status).json(await aboutMeView(db, workspaceId));
  };

  router.get('/about-me', async (_req, res) => {
    await sendView(res);
  });

  router.post('/about-me', async (req, res) => {
    const { text } = parseBody(addAboutMeLineRequestSchema, req);
    const outcome = await withTransaction(db, (client) =>
      addLine(client, workspaceId, { text, source: 'you', conversationId: null, messageId: null }),
    );
    if (outcome !== 'added') {
      res.status(409).json({ error: REFUSALS[outcome], reason: outcome });
      return;
    }
    await sendView(res, 201);
  });

  router.patch('/about-me/:id', async (req, res) => {
    const id = paramId(req);
    const { text } = parseBody(editAboutMeLineRequestSchema, req);
    const outcome = await withTransaction(db, (client) => editLine(client, workspaceId, id, text));
    if (outcome === 'missing') {
      res.status(404).json({ error: NOT_FOUND });
      return;
    }
    if (outcome !== 'saved') {
      res.status(409).json({ error: REFUSALS[outcome], reason: outcome });
      return;
    }
    await sendView(res);
  });

  router.delete('/about-me/:id', async (req, res) => {
    const id = paramId(req);
    const forget = parseQuery(removeAboutMeLineQuerySchema, req).forget === 'true';
    await withTransaction(db, (client) => removeLine(client, workspaceId, id, { forget }));
    await sendView(res);
  });

  return router;
}
