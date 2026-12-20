import { PullFilesError, watchedFiles } from '../pr-follow-up/files.ts';
import { Router } from 'express';
import { editCheck } from '../pr-tracking/check-ins.ts';
import { checkEdit, trackPullRequestSchema } from '@spark-outpost/contracts';
import { chatPullList } from '../pr-follow-up/view.ts';
import { trackLinkedPull } from '../pr-tracking/linked.ts';
import { chatPullRefresher, pullRefresher } from '../pr-tracking/refresh.ts';
import { gitHubDepsOf, type GitHubRouteDeps } from './ship-routes.ts';
import { paramId, parseBody } from './validation.ts';

export function prFollowUpRoutes(deps: GitHubRouteDeps): Router {
  const { db, workspaceId } = deps;
  const router = Router();
  const refresher = chatPullRefresher(gitHubDepsOf(deps));
  const pulls = pullRefresher(db);
  const pendingFiles = new Map<string, ReturnType<typeof watchedFiles>>();

  router.post('/conversations/:id/pull-requests/:watchId/check-in', async (req, res) => {
    const chat = paramId(req);
    if (
      !(await editCheck(db, workspaceId, chat, paramId(req, 'watchId'), parseBody(checkEdit, req)))
    ) {
      res.status(409).json({
        error: 'The PR or follow-up changed, or the time has passed. Refresh and try again.',
      });
      return;
    }
    res.json(await chatPullList(db, workspaceId, chat));
  });
  router.get('/conversations/:id/pull-requests', async (req, res) => {
    res.json(await chatPullList(db, workspaceId, paramId(req)));
  });

  router.get('/conversations/:id/pull-requests/:watchId/files', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const chatId = paramId(req);
    const watchId = paramId(req, 'watchId');
    const key = chatId + '/' + watchId;
    let pending = pendingFiles.get(key);
    if (!pending) {
      pending = watchedFiles(gitHubDepsOf(deps), chatId, watchId).finally(() =>
        pendingFiles.delete(key),
      );
      pendingFiles.set(key, pending);
    }
    const result = await pending.catch((error: unknown) => {
      if (error instanceof PullFilesError) return error;
      throw error;
    });
    if (result instanceof PullFilesError) {
      res.status(result.status).json({ error: result.message });
      return;
    }
    if (result === null) res.status(404).json({ error: 'That pull request is not in this chat.' });
    else if (!result)
      res.status(409).json({ error: 'Connect GitHub to read files in this repository.' });
    else res.json(result);
  });

  router.post('/conversations/:id/pull-requests/refresh', async (req, res) => {
    const conversationId = paramId(req);
    const { rowCount } = await db.query(
      'SELECT 1 FROM conversations WHERE id = $1 AND workspace_id = $2',
      [conversationId, workspaceId],
    );
    if (rowCount) {
      await refresher.refresh(conversationId).catch((error: unknown) => {
        console.error('Could not refresh the pull requests of a chat', error);
      });
    }
    res.json(await chatPullList(db, workspaceId, conversationId));
  });

  router.post('/conversations/:id/pull-requests/track', async (req, res) => {
    const conversationId = paramId(req);
    const { url } = parseBody(trackPullRequestSchema, req);
    const { rowCount } = await db.query(
      'SELECT 1 FROM conversations WHERE id = $1 AND workspace_id = $2',
      [conversationId, workspaceId],
    );
    if (!rowCount) {
      res.status(404).json({ error: 'Chat not found.' });
      return;
    }
    const outcome = await trackLinkedPull(db, conversationId, url);
    if (outcome.kind === 'refused') {
      res.status(400).json({ error: outcome.reason });
      return;
    }
    if (outcome.kind === 'elsewhere') {
      res.status(409).json({
        error: `Opened in ${outcome.openedIn.title}.`,
        openedIn: outcome.openedIn,
      });
      return;
    }
    res.json(await chatPullList(db, workspaceId, conversationId));
  });

  router.post('/conversations/:id/pull-requests/:watchId/refresh', async (req, res) => {
    const conversationId = paramId(req);
    const watchId = paramId(req, 'watchId');
    const outcome = await pulls.refresh({ workspaceId, conversationId, watchId });
    if (!outcome.found) {
      res.status(404).json({ error: 'That pull request is not in this chat.' });
      return;
    }
    res.json({
      ...(await chatPullList(db, workspaceId, conversationId)),
      problem: outcome.problem,
    });
  });

  return router;
}
