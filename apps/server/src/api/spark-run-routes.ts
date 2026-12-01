import { Router } from 'express';
import {
  createWorkItemRequestSchema,
  putConversationTagsRequestSchema,
  sparkRunFiltersSchema,
  sparkRunListQuerySchema,
  updateWorkItemRequestSchema,
  type ConversationTagsResponse,
} from '@spark-outpost/contracts';
import type { Db } from '../persistence/db.ts';
import { sparkRunBoard } from '../spark-run/board.ts';
import { SparkRunNotFoundError, WorkItemConflictError } from '../spark-run/listed-chat.ts';
import { listSparkRuns, sparkRunSummary } from '../spark-run/run-list.ts';
import { getChatTags, replaceChatTags } from '../spark-run/tags.ts';
import { workItemById, workItemDetail } from '../spark-run/work-item-detail.ts';
import { createWorkItem, deleteWorkItem, updateWorkItem } from '../spark-run/work-items.ts';
import { paramId, parseBody, parseQuery } from './validation.ts';

interface SparkRunRouteDeps {
  db: Db;
  workspaceId: string;
}

export function sparkRunErrorStatus(error: unknown): { status: number; message: string } | null {
  if (error instanceof SparkRunNotFoundError) return { status: 404, message: error.message };
  if (error instanceof WorkItemConflictError) return { status: 409, message: error.message };
  return null;
}

export function sparkRunRoutes({ db, workspaceId }: SparkRunRouteDeps): Router {
  const router = Router();

  router.get('/spark-run/runs', async (req, res) => {
    res.json(await listSparkRuns(db, workspaceId, parseQuery(sparkRunListQuerySchema, req)));
  });

  router.get('/spark-run/summary', async (req, res) => {
    res.json(await sparkRunSummary(db, workspaceId, parseQuery(sparkRunFiltersSchema, req)));
  });

  router.get('/spark-run/board', async (_req, res) => {
    res.json(await sparkRunBoard(db, workspaceId));
  });

  router.post('/spark-run/work-items', async (req, res) => {
    const created = await createWorkItem(
      db,
      workspaceId,
      parseBody(createWorkItemRequestSchema, req),
    );
    res.status(201).json(await workItemById(db, workspaceId, created.id));
  });

  router.get('/spark-run/work-items/:id', async (req, res) => {
    res.json(await workItemDetail(db, workspaceId, paramId(req)));
  });

  router.patch('/spark-run/work-items/:id', async (req, res) => {
    const id = paramId(req);
    await updateWorkItem(db, workspaceId, id, parseBody(updateWorkItemRequestSchema, req));
    res.json(await workItemById(db, workspaceId, id));
  });

  router.delete('/spark-run/work-items/:id', async (req, res) => {
    await deleteWorkItem(db, workspaceId, paramId(req));
    res.status(204).end();
  });

  router.get('/conversations/:id/tags', async (req, res) => {
    const body: ConversationTagsResponse = {
      tags: await getChatTags(db, workspaceId, paramId(req)),
    };
    res.json(body);
  });

  router.put('/conversations/:id/tags', async (req, res) => {
    const { tags } = parseBody(putConversationTagsRequestSchema, req);
    const body: ConversationTagsResponse = {
      tags: await replaceChatTags(db, workspaceId, paramId(req), tags),
    };
    res.json(body);
  });

  return router;
}
