import { Router, type Request, type Response } from 'express';
import {
  addCampMemoryRequestSchema,
  campFoundChoiceSchema,
  editCampMemoryRequestSchema,
} from '@spark-outpost/contracts';
import {
  CampFactChanged,
  campBriefing,
  campList,
  chooseFound,
  findCamp,
} from '../memory/camp/briefing.ts';
import { editCampLine, removeCampLine } from '../memory/camp/lines.ts';
import { CampReadTimeout } from '../memory/camp/verify.ts';
import { withTransaction, type Db } from '../persistence/db.ts';
import { savedOrRefused } from './memory-routes.ts';
import { paramId, parseBody } from './validation.ts';

const CAMP_GONE = 'That camp no longer exists.';
const LINE_GONE = 'That line is no longer in this briefing.';

export function campMemoryRoutes({ db, workspaceId }: { db: Db; workspaceId: string }) {
  const router = Router();

  const gone = (res: Response, error: string) => void res.status(404).json({ error });

  const campOf = async (req: Request, res: Response) => {
    const camp = await findCamp(db, workspaceId, paramId(req));
    if (!camp) gone(res, CAMP_GONE);
    return camp;
  };

  router.get('/memory/camps', async (_req, res) => {
    res.json(await campList(db, workspaceId, new Date()));
  });

  router.get('/memory/camps/:id', async (req, res) => {
    const view = await campBriefing(db, workspaceId, paramId(req), new Date());
    if (view) res.json(view);
    else gone(res, CAMP_GONE);
  });

  router.post('/memory/camps/:id/lines', async (req, res) => {
    const camp = await campOf(req, res);
    if (!camp) return;
    const { operationId, text, section } = parseBody(addCampMemoryRequestSchema, req);
    const result = await savedOrRefused(db, workspaceId, res, {
      operationId,
      target: { kind: 'camp', campId: camp.id, expectedName: null, section },
      text,
      origin: { conversationId: null },
    });
    if (!result) return;
    const view = await campBriefing(db, workspaceId, camp.id, new Date());
    if (view) res.json({ result, view });
    else gone(res, CAMP_GONE);
  });

  router.patch('/memory/camps/:id/lines/:lineId', async (req, res) => {
    const camp = await campOf(req, res);
    if (!camp) return;
    const lineId = paramId(req, 'lineId');
    const change = parseBody(editCampMemoryRequestSchema, req);
    const edited = await withTransaction(db, (client) =>
      editCampLine(client, workspaceId, camp.id, { lineId, ...change }),
    );
    const view = await campBriefing(db, workspaceId, camp.id, new Date());
    if (edited.outcome === 'missing' || !view) gone(res, LINE_GONE);
    else res.json({ ...edited, view });
  });

  router.delete('/memory/camps/:id/lines/:lineId', async (req, res) => {
    const camp = await campOf(req, res);
    if (!camp) return;
    const lineId = paramId(req, 'lineId');
    const removed = await withTransaction(db, (client) =>
      removeCampLine(client, workspaceId, camp.id, lineId),
    );
    const view = await campBriefing(db, workspaceId, camp.id, new Date());
    if (!removed || !view) gone(res, LINE_GONE);
    else res.json(view);
  });

  router.post('/memory/camps/:id/found', async (req, res) => {
    const camp = await campOf(req, res);
    if (!camp) return;
    const choice = parseBody(campFoundChoiceSchema, req);
    try {
      const chosen = await chooseFound(db, workspaceId, camp, choice);
      if (chosen === 'missing') {
        gone(res, CAMP_GONE);
        return;
      }
      if (chosen === 'full') {
        res.status(409).json({ error: 'This briefing is full. Remove or shorten a line first.' });
        return;
      }
    } catch (error) {
      if (error instanceof CampReadTimeout) {
        res.status(503).json({ error: 'The camp took too long to check. Try again.' });
        return;
      }
      if (!(error instanceof CampFactChanged)) throw error;
      res.status(409).json({ error: 'package.json changed since this was shown. Look again.' });
      return;
    }
    const view = await campBriefing(db, workspaceId, camp.id, new Date());
    if (view) res.json(view);
    else gone(res, CAMP_GONE);
  });

  return router;
}
