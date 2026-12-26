import { Router, type Request, type Response } from 'express';
import {
  addSparkMemoryRequestSchema,
  editSparkMemoryRequestSchema,
  memoryCommandSchema,
} from '@spark-outpost/contracts';
import {
  MemoryOperationExpiredError,
  MemoryOperationReusedError,
  applyMemoryCommand,
  undoMemoryCommand,
  type AppliedCommand,
} from '../memory/command.ts';
import { suppress, suppressionHash } from '../memory/review/suppress.ts';
import { editLineOf, removeLineOf } from '../memory/line-store.ts';
import { sparkLines, sparkMemoryView } from '../memory/spark-lines.ts';
import { withTransaction, type Db } from '../persistence/db.ts';
import { getTeammate } from '../persistence/teammates.ts';
import { paramId, parseBody } from './validation.ts';

export interface MemoryRouteDeps {
  db: Db;
  workspaceId: string;
}

const LINE_GONE = 'That line is no longer in this Spark’s memory.';
const SAVE_GONE = 'That save no longer exists.';

export async function savedOrRefused(
  db: Db,
  workspaceId: string,
  res: Response,
  command: AppliedCommand,
) {
  try {
    return await applyMemoryCommand(db, workspaceId, command);
  } catch (error) {
    const refused =
      error instanceof MemoryOperationReusedError || error instanceof MemoryOperationExpiredError;
    if (!refused) throw error;
    res.status(409).json({ error: error.message });
    return null;
  }
}

export function memoryRoutes({ db, workspaceId }: MemoryRouteDeps): Router {
  const router = Router();

  const sparkId = async (req: Request) => {
    const id = paramId(req);
    await getTeammate(db, workspaceId, id);
    return id;
  };

  const applied = (res: Response, command: AppliedCommand) =>
    savedOrRefused(db, workspaceId, res, command);

  router.post('/memory/commands', async (req, res) => {
    const command = parseBody(memoryCommandSchema, req);
    const result = await applied(res, command);
    if (result) res.json(result);
  });

  router.post('/memory/commands/:id/undo', async (req, res) => {
    const result = await undoMemoryCommand(db, workspaceId, paramId(req));
    if (!result) {
      res.status(404).json({ error: SAVE_GONE });
      return;
    }
    res.json(result);
  });

  router.get('/teammates/:id/memory', async (req, res) => {
    res.json(await sparkMemoryView(db, workspaceId, await sparkId(req)));
  });

  router.post('/teammates/:id/memory', async (req, res) => {
    const id = await sparkId(req);
    const { operationId, text } = parseBody(addSparkMemoryRequestSchema, req);
    const result = await applied(res, {
      operationId,
      target: { kind: 'spark', sparkId: id, expectedName: null },
      text,
      origin: { conversationId: null },
    });
    if (result) res.json({ result, view: await sparkMemoryView(db, workspaceId, id) });
  });

  router.patch('/teammates/:id/memory/:lineId', async (req, res) => {
    const id = await sparkId(req);
    const lineId = paramId(req, 'lineId');
    const { text, revision } = parseBody(editSparkMemoryRequestSchema, req);
    const {
      outcome,
      reason,
      revision: saved,
    } = await withTransaction(db, (client) =>
      editLineOf(client, sparkLines(workspaceId, id), { lineId, text, revision }),
    );
    if (outcome === 'missing') {
      res.status(404).json({ error: LINE_GONE });
      return;
    }
    res.json({
      outcome,
      reason,
      revision: saved,
      view: await sparkMemoryView(db, workspaceId, id),
    });
  });

  router.delete('/teammates/:id/memory/:lineId', async (req, res) => {
    const id = await sparkId(req);
    const lineId = paramId(req, 'lineId');
    const removed = await withTransaction(db, async (client) => {
      const line = await removeLineOf(client, sparkLines(workspaceId, id), lineId);
      if (!line) return false;
      const hash = suppressionHash(workspaceId, id, line.key);
      await suppress(client, workspaceId, id, hash, 'removed');
      return true;
    });
    if (!removed) {
      res.status(404).json({ error: LINE_GONE });
      return;
    }
    res.json(await sparkMemoryView(db, workspaceId, id));
  });

  return router;
}
