import { Router } from 'express';
import { SlackcliInstallError } from '../slackcli/install.ts';
import {
  fakeSlackcliService,
  realSlackcliService,
  type SlackcliService,
} from '../slackcli/service.ts';

export interface SlackcliRouteDeps {
  slackcli?: { dataDir: string; fake: boolean };
}

export function slackcliRoutes({ slackcli }: SlackcliRouteDeps): Router {
  if (!slackcli) return Router();
  const service = slackcli.fake ? fakeSlackcliService : realSlackcliService;
  return slackcliRouter(service(slackcli.dataDir));
}

export function slackcliRouter(slackcli: SlackcliService): Router {
  const router = Router();

  router.get('/slackcli', async (_req, res) => {
    res.json(await slackcli.status());
  });

  router.post('/slackcli/install', async (_req, res) => {
    try {
      res.json(await slackcli.install());
    } catch (error) {
      if (!(error instanceof SlackcliInstallError)) throw error;
      res.status(502).json({ error: error.message });
    }
  });

  router.post('/slackcli/update', async (_req, res) => {
    try {
      res.json(await slackcli.update());
    } catch (error) {
      if (!(error instanceof SlackcliInstallError)) throw error;
      res.status(502).json({ error: error.message });
    }
  });

  router.post('/slackcli/sign-in', async (_req, res) => {
    res.json(await slackcli.signIn());
  });

  router.delete('/slackcli', async (_req, res) => {
    try {
      res.json(await slackcli.remove());
    } catch (error) {
      if (!(error instanceof SlackcliInstallError)) throw error;
      res.status(502).json({ error: error.message });
    }
  });

  return router;
}
