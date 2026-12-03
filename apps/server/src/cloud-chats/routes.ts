import { Router } from 'express';
import { z } from 'zod';
import {
  hostedCardAnswerSchema,
  hostedFollowUpRequestSchema,
  startCloudChatRequestSchema,
  updateCloudChatRequestSchema,
  type CloudChatList,
  type CloudTargetList,
} from '@spark-outpost/contracts';
import { BadRequestError, paramId, parseBody, parseQuery } from '../api/validation.ts';
import type { Db } from '../persistence/db.ts';
import type { HostedSparks } from '../hosted-sparks/service.ts';
import { createCloudChats } from './service.ts';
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
}

const targetsQuery = z.object({ projectId: z.uuid().optional() });

export function cloudChatErrorStatus(error: unknown): { status: number; message: string } | null {
  return error instanceof CloudChatMissingError ? { status: 404, message: error.message } : null;
}

export function cloudChatRoutes(deps: CloudChatRouteDeps): Router {
  const router = Router();
  const { db, workspaceId } = deps;
  const chats = () => {
    if (!deps.hostedSparks) throw new BadRequestError('Cloud chats are not available here.');
    return createCloudChats({ db, workspaceId, sparks: deps.hostedSparks });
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
