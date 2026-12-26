import { Router, type Response } from 'express';
import {
  ABOUT_ME_LINE_MAX_LENGTH,
  ABOUT_ME_MAX_CHARS,
  aboutMeRows,
  removeAboutMeLineQuerySchema,
  saveAboutMeRequestSchema,
} from '@spark-outpost/contracts';
import type { DocumentRefusal } from '../about-me/lines.ts';
import { removeLine, replaceLines } from '../about-me/store.ts';
import { aboutMeView } from '../about-me/view.ts';
import { withTransaction, type Db } from '../persistence/db.ts';
import { paramId, parseBody, parseQuery } from './validation.ts';

export interface AboutMeRouteDeps {
  db: Db;
  workspaceId: string;
}

function named(rows: readonly number[]): { rows: string; one: boolean } {
  const last = rows.at(-1);
  if (rows.length < 2) return { rows: `Row ${last}`, one: true };
  return { rows: `Rows ${rows.slice(0, -1).join(', ')} and ${last}`, one: false };
}

function refusalSentence({ reason, rows }: DocumentRefusal): string {
  const { rows: which, one } = named(rows);
  if (reason === 'too_long') {
    return `${which} ${one ? 'is' : 'are'} longer than ${ABOUT_ME_LINE_MAX_LENGTH} characters.`;
  }
  if (reason === 'hidden') {
    return `${which} ${one ? 'has' : 'have'} characters that cannot be seen. Type ${one ? 'it' : 'them'} again.`;
  }
  if (reason === 'secret') {
    return `${which} ${one ? 'looks' : 'look'} like a password, key or token. About me does not keep secrets.`;
  }
  if (reason === 'duplicate') return `${which} say the same thing.`;
  return `About me holds ${ABOUT_ME_MAX_CHARS.toLocaleString('en-US')} characters. Shorten or remove rows.`;
}

export function aboutMeRoutes(deps: AboutMeRouteDeps): Router {
  const router = Router();
  const { db, workspaceId } = deps;

  const sendView = async (res: Response) => {
    res.json(await aboutMeView(db, workspaceId));
  };

  router.get('/about-me', async (_req, res) => {
    await sendView(res);
  });

  router.put('/about-me', async (req, res) => {
    const { text, base } = parseBody(saveAboutMeRequestSchema, req);
    const outcome = await withTransaction(db, (client) =>
      replaceLines(
        client,
        workspaceId,
        aboutMeRows(text),
        base === undefined ? undefined : aboutMeRows(base),
      ),
    );
    if (outcome !== 'saved') {
      res.status(409).json({ error: refusalSentence(outcome), ...outcome });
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
