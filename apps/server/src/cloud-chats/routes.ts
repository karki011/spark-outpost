import { Router } from 'express';
import { z } from 'zod';
import {
  hostedCardAnswerSchema,
  hostedFollowUpRequestSchema,
  startCloudChatRequestSchema,
  updateCloudChatRequestSchema,
  type CloudChatList,
  type CloudTargetList,
  type SettledCloudStart,
} from '@spark-outpost/contracts';
import { BadRequestError, paramId, parseBody, parseQuery } from '../api/validation.ts';
import type { Db } from '../persistence/db.ts';
import type { HostedSparks } from '../hosted-sparks/service.ts';
import { CloudChatNotStartedError, createCloudChats } from './service.ts';
import { CLOUD_START_TIMING, cloudStarts, type CloudStartTiming } from './starts.ts';
import {
  CloudChatMissingError,
  archiveCloudChat,
  cloudChat,
  deleteCloudChat,
  listCloudChats,
  renameCloudChat,
} from './store.ts';

export interface CloudChatRouteDeps {
  db: Db;
  workspaceId: string;
  hostedSparks?: HostedSparks | null;
  cloudChatStart?: CloudStartTiming;
}

const targetsQuery = z.object({ projectId: z.uuid().optional() });

export function cloudChatErrorStatus(error: unknown): { status: number; message: string } | null {
  if (error instanceof CloudChatMissingError) return { status: 404, message: error.message };
  if (error instanceof CloudChatNotStartedError) return { status: 409, message: error.message };
  return null;
}

export function cloudChatRoutes(deps: CloudChatRouteDeps): Router {
  const router = Router();
  const { db, workspaceId } = deps;
  const sparks = deps.hostedSparks ?? null;
  const service = sparks
    ? createCloudChats({
        db,
        workspaceId,
        sparks,
        starts: cloudStarts({
          db,
          workspaceId,
          sparks,
          timing: deps.cloudChatStart ?? CLOUD_START_TIMING,
        }),
      })
    : null;
  const chats = () => {
    if (!service) throw new BadRequestError('Cloud chats are not available here.');
    return service;
  };

  router.get('/cloud-chats', async (_req, res) => {
    const body: CloudChatList = { chats: await listCloudChats(db, workspaceId) };
    res.json(body);
  });

  router.get('/cloud-chats/targets', async (req, res) => {
    const { projectId } = parseQuery(targetsQuery, req);
    const body: CloudTargetList = {
      targets: deps.hostedSparks ? await chats().targets(projectId ?? null) : [],
    };
    res.json(body);
  });

  router.post('/cloud-chats', async (req, res) => {
    const request = parseBody(startCloudChatRequestSchema, req);
    res.status(201).json(await chats().start(request));
  });

  router.get('/cloud-chats/:id', async (req, res) => {
    res.json(await chats().page(paramId(req)));
  });

  router.post('/cloud-chats/:id/settle', async (req, res) => {
    const body: SettledCloudStart = { chat: await chats().settle(paramId(req)) };
    res.json(body);
  });

  router.post('/cloud-chats/:id/retry', async (req, res) => {
    res.json(await chats().retry(paramId(req)));
  });

  router.post('/cloud-chats/:id/messages', async (req, res) => {
    const { messageId, text } = parseBody(hostedFollowUpRequestSchema, req);
    res.status(201).json(await chats().send(paramId(req), messageId, text));
  });

  router.post('/cloud-chats/:id/stop', async (req, res) => {
    res.json(await chats().stop(paramId(req)));
  });

  router.post('/cloud-chats/:id/cards/:cardId', async (req, res) => {
    const answer = parseBody(hostedCardAnswerSchema, req);
    res.json(await chats().answer(paramId(req), paramId(req, 'cardId'), answer));
  });

  router.patch('/cloud-chats/:id', async (req, res) => {
    const id = paramId(req);
    const change = parseBody(updateCloudChatRequestSchema, req);
    await cloudChat(db, workspaceId, id);
    if (change.title !== undefined) await renameCloudChat(db, workspaceId, id, change.title);
    if (change.archived !== undefined) await archiveCloudChat(db, workspaceId, id, change.archived);
    res.json(await cloudChat(db, workspaceId, id));
  });

  router.delete('/cloud-chats/:id', async (req, res) => {
    if (!(await deleteCloudChat(db, workspaceId, paramId(req)))) {
      throw new CloudChatMissingError('Cloud chat not found.');
    }
    res.status(204).end();
  });

  return router;
}
