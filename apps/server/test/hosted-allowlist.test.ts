import express from 'express';
import { describe, expect, it } from 'vitest';
import { sparkRunRoutes } from '../src/api/spark-run-routes.ts';
import { SPARK_RUN_ROUTES } from '../src/hosted/access.ts';
import type { Db } from '../src/persistence/db.ts';
import { registeredRoutes } from './remote-routes-support.ts';

describe('hosted allowlist', () => {
  it('lets signed-in people reach exactly the Spark Run routes', () => {
    const app = express();
    app.use('/api', sparkRunRoutes({ db: {} as Db, workspaceId: 'w' }));
    expect(registeredRoutes(app)).toEqual([...SPARK_RUN_ROUTES].sort());
  });
});
