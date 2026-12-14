import { Router, type Request } from 'express';
import {
  analyticsQuerySchema,
  chatSuggestionsSettingSchema,
  rollupQuerySchema,
  type AnalyticsWindow,
} from '@spark-outpost/contracts';
import { z } from 'zod';
import { memoryImpact } from '../analytics/memory-impact.ts';
import { insightsReport } from '../analytics/insights.ts';
import { overviewReport, rollupReport, spendReport } from '../analytics/report.ts';
import { resolveWindow } from '../analytics/window.ts';
import { decideSuggestion, setSuggestionsEnabled } from '../persistence/chat-suggestions.ts';
import type { Db } from '../persistence/db.ts';
import { refreshSuggestions, suggestionsState } from '../suggestions/service.ts';
import { timeZoneParam } from './time-zone-param.ts';
import { BadRequestError, paramId, parseBody, parseQuery } from './validation.ts';

export interface AnalyticsRouteDeps {
  db: Db;
  workspaceId: string;
}

function requestWindow(req: Request): AnalyticsWindow {
  const query = analyticsQuerySchema.safeParse(req.query);
  if (!query.success) {
    throw new BadRequestError(
      'Pass range 7d, 30d or 90d, or range custom with from and to dates (YYYY-MM-DD).',
    );
  }
  const window = resolveWindow(query.data, timeZoneParam(req.query.tz));
  if (!window) throw new BadRequestError('A custom range can cover at most 366 days.');
  return window;
}

export function analyticsRoutes({ db, workspaceId }: AnalyticsRouteDeps): Router {
  const router = Router();

  router.get('/analytics/overview', async (req, res) => {
    res.json(await overviewReport(db, workspaceId, requestWindow(req)));
  });

  router.get('/analytics/spend', async (req, res) => {
    res.json(await spendReport(db, workspaceId, requestWindow(req)));
  });

  router.get('/analytics/insights', async (req, res) => {
    res.json(await insightsReport(db, workspaceId, requestWindow(req)));
  });

  router.get('/analytics/memory-impact', async (req, res) => {
    const filters = parseQuery(
      z.object({
        sparkId: z.uuid().optional(),
        campId: z.uuid().optional(),
        provider: z.string().min(1).max(100).optional(),
      }),
      req,
    );
    res.json(await memoryImpact(db, workspaceId, requestWindow(req), filters));
  });

  router.get('/analytics/suggestions', async (_req, res) => {
    res.json(await suggestionsState(db, workspaceId));
  });

  router.put('/analytics/suggestions/setting', async (req, res) => {
    const { enabled } = parseBody(chatSuggestionsSettingSchema, req);
    await setSuggestionsEnabled(db, workspaceId, enabled);
    res.json(await suggestionsState(db, workspaceId));
  });

  router.post('/analytics/suggestions/refresh', async (_req, res) => {
    res.json(await refreshSuggestions(db, workspaceId));
  });

  for (const [path, status] of [
    ['done', 'done'],
    ['dismiss', 'dismissed'],
  ] as const) {
    router.post(`/analytics/suggestions/:id/${path}`, async (req, res) => {
      await decideSuggestion(db, workspaceId, paramId(req), status);
      res.json(await suggestionsState(db, workspaceId));
    });
  }

  router.get('/analytics/rollups', async (req, res) => {
    const window = requestWindow(req);
    const query = rollupQuerySchema.safeParse(req.query);
    if (!query.success) {
      throw new BadRequestError(
        'Pass groupBy day, project, provider, model, category or jev_decision.',
      );
    }
    res.json(await rollupReport(db, workspaceId, window, query.data.groupBy));
  });

  return router;
}
