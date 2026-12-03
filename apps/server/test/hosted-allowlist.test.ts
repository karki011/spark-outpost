import express from 'express';
import { describe, expect, it } from 'vitest';
import { hostedRunRoutes } from '../src/api/hosted-run-routes.ts';
import { sparkRunRoutes } from '../src/api/spark-run-routes.ts';
import { HOSTED_RUN_ROUTES, SPARK_RUN_ROUTES } from '../src/hosted/access.ts';
import type { Db } from '../src/persistence/db.ts';
import { registeredRoutes } from './remote-routes-support.ts';

describe('hosted allowlist', () => {
  it('lets signed-in people reach exactly the Spark Run routes', () => {
    const app = express();
    app.use('/api', sparkRunRoutes({ db: {} as Db, workspaceId: 'w', hostedMode: true }));
    app.use(
      '/api',
      hostedRunRoutes({
        db: {} as Db,
        workspaceId: 'w',
        hostedMode: true,
        settings: { agent: null, workDir: null, repositories: [], testAgent: false },
        secrets: { get: async () => null },
        cloneRoot: '/nonexistent',
      }),
    );
    expect(registeredRoutes(app)).toEqual([...SPARK_RUN_ROUTES, ...HOSTED_RUN_ROUTES].sort());
  });
});
