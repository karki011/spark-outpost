import { Router } from 'express';
import { z } from 'zod';
import {
  githubRepoSlugSchema,
  githubInboxSeenRequestSchema,
  githubInboxWindowRequestSchema,
  githubPullIdSchema,
} from '@spark-outpost/contracts';
import { avatarImage } from '../github-inbox/avatars.ts';
import { loadPullDetails } from '../github-inbox/details.ts';
import { inboxAvatarUrl, loadGithubInbox } from '../github-inbox/load.ts';
import { markInboxSeen, saveInboxWindowDays } from '../persistence/github-inbox.ts';
import { repoPins, RepoPinsError, saveRepoPins } from '../persistence/github-repo-pins.ts';
import type { GitHubDeps } from '../ship/github/access.ts';
import { BadRequestError, parseBody } from './validation.ts';

const HEAD_SHA = /^[0-9a-f]{40,64}$/;
const HOST = /^[a-z0-9.-]{1,253}$/i;
const LOGIN = /^[A-Za-z0-9_.-]{1,100}(\[bot\])?$/;
const NO_AVATAR = 'No avatar for that person.';
const pinsRequestSchema = z.object({ repos: z.array(githubRepoSlugSchema).max(50) });

async function savePins(deps: GitHubDeps, repos: readonly string[]): Promise<string[]> {
  try {
    return await saveRepoPins(deps.db, deps.workspaceId, repos);
  } catch (error) {
    if (error instanceof RepoPinsError) throw new BadRequestError(error.message);
    throw error;
  }
}

export function githubInboxRoutes(deps: GitHubDeps): Router {
  const router = Router();

  router.get('/github/inbox', async (req, res) => {
    res.json(await loadGithubInbox(deps, { refresh: req.query.refresh === '1' }));
  });

  router.get('/github/inbox/details', async (req, res) => {
    const id = githubPullIdSchema.safeParse(req.query.id);
    if (!id.success) throw new BadRequestError('Invalid request: id.');
    res.json(await loadPullDetails(deps, id.data));
  });

  router.get('/github/inbox/avatar', async (req, res) => {
    const { host, login } = req.query;
    if (
      typeof host !== 'string' ||
      !HOST.test(host) ||
      typeof login !== 'string' ||
      !LOGIN.test(login)
    ) {
      throw new BadRequestError('Invalid request: host, login.');
    }
    const url = inboxAvatarUrl(deps.db, host, login);
    const avatar = url ? await avatarImage(deps, url, host) : null;
    if (!avatar) {
      res.status(404).json({ error: NO_AVATAR });
      return;
    }
    res
      .status(200)
      .set({
        'Content-Type': avatar.type,
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'",
        'Cache-Control': 'private, max-age=86400',
      })
      .end(avatar.body);
  });

  router.post('/github/inbox/seen', async (req, res) => {
    const seen = parseBody(githubInboxSeenRequestSchema, req);
    if (!githubPullIdSchema.safeParse(seen.id).success || !HEAD_SHA.test(seen.headSha)) {
      throw new BadRequestError('Invalid request: id, headSha.');
    }
    await markInboxSeen(deps.db, deps.workspaceId, seen.id, seen.headSha);
    res.json(await loadGithubInbox(deps));
  });

  router.put('/github/inbox/window', async (req, res) => {
    const { windowDays } = parseBody(githubInboxWindowRequestSchema, req);
    await saveInboxWindowDays(deps.db, deps.workspaceId, windowDays);
    res.json(await loadGithubInbox(deps));
  });

  router.get('/github/repo-pins', async (_req, res) => {
    res.json({ repos: await repoPins(deps.db, deps.workspaceId) });
  });

  router.put('/github/repo-pins', async (req, res) => {
    const { repos } = parseBody(pinsRequestSchema, req);
    res.json({ repos: await savePins(deps, repos) });
  });

  return router;
}
