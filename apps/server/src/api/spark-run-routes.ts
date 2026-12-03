import { Router, type Response } from 'express';
import {
  createWorkItemRequestSchema,
  putConversationTagsRequestSchema,
  sparkRunFiltersSchema,
  sparkRunListQuerySchema,
  updateWorkItemRequestSchema,
  type ConversationTagsResponse,
} from '@spark-outpost/contracts';
import type { Db } from '../persistence/db.ts';
import { chatToActOn, runActor } from '../hosted/run-access.ts';
import { SparkRunNotFoundError, WorkItemConflictError } from '../spark-run/listed-chat.ts';
import { listSparkRuns, sparkRunSummary } from '../spark-run/run-list.ts';
import { getChatTags, replaceChatTags } from '../spark-run/tags.ts';
import { workItemById, workItemDetail } from '../spark-run/work-item-detail.ts';
import { createWorkItem, deleteWorkItem, updateWorkItem } from '../spark-run/work-items.ts';
import { paramId, parseBody, parseQuery } from './validation.ts';

interface SparkRunRouteDeps {
  db: Db;
  workspaceId: string;
  hostedMode: boolean;
}

export function sparkRunErrorStatus(error: unknown): { status: number; message: string } | null {
  if (error instanceof SparkRunNotFoundError) return { status: 404, message: error.message };
  if (error instanceof WorkItemConflictError) return { status: 409, message: error.message };
  return null;
}

export function sparkRunRoutes({ db, workspaceId, hostedMode }: SparkRunRouteDeps): Router {
  const router = Router();
  const mayChange = async (res: Response, conversationId: string) => {
    if (hostedMode) await chatToActOn(db, workspaceId, conversationId, runActor(res, true));
  };
  const mayChangeItem = async (res: Response, id: string) => {
    if (hostedMode) await mayChange(res, (await workItemById(db, workspaceId, id)).conversationId);
  };

  router.get('/spark-run/runs', async (req, res) => {
    res.json(await listSparkRuns(db, workspaceId, parseQuery(sparkRunListQuerySchema, req)));
  });

  router.get('/spark-run/summary', async (req, res) => {
    res.json(await sparkRunSummary(db, workspaceId, parseQuery(sparkRunFiltersSchema, req)));
  });

  router.post('/spark-run/work-items', async (req, res) => {
    const request = parseBody(createWorkItemRequestSchema, req);
    await mayChange(res, request.conversationId);
    const created = await createWorkItem(db, workspaceId, request);
    res.status(201).json(await workItemById(db, workspaceId, created.id));
  });

  router.get('/spark-run/work-items/:id', async (req, res) => {
    res.json(await workItemDetail(db, workspaceId, paramId(req)));
  });

  router.patch('/spark-run/work-items/:id', async (req, res) => {
    const id = paramId(req);
    const change = parseBody(updateWorkItemRequestSchema, req);
    await mayChangeItem(res, id);
    await updateWorkItem(db, workspaceId, id, change);
    res.json(await workItemById(db, workspaceId, id));
  });

  router.delete('/spark-run/work-items/:id', async (req, res) => {
    await mayChangeItem(res, paramId(req));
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
    await mayChange(res, paramId(req));
    const body: ConversationTagsResponse = {
      tags: await replaceChatTags(db, workspaceId, paramId(req), tags),
    };
    res.json(body);
  });

  return router;
}
