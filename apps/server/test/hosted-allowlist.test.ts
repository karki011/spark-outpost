import express from 'express';
import { describe, expect, it } from 'vitest';
import { hostedProviderRoutes } from '../src/api/hosted-provider-routes.ts';
import { hostedRunRoutes } from '../src/api/hosted-run-routes.ts';
import { sparkRunRoutes } from '../src/api/spark-run-routes.ts';
import { agentRunRoutes } from '../src/hosted/agent-runs/routes.ts';
import { agentTokenRoutes } from '../src/hosted/agent-tokens/routes.ts';
import {
  AGENT_ROUTES,
  COOKIE_ONLY_ROUTES,
  HOSTED_PROVIDER_ROUTES,
  HOSTED_RUN_ROUTES,
  SPARK_RUN_ROUTES,
} from '../src/hosted/access.ts';
import { memorySecretStore } from '../src/setup/secrets.ts';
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
    app.use(
      '/api',
      hostedProviderRoutes({
        db: {} as Db,
        workspaceId: 'w',
        hostedMode: true,
        secrets: memorySecretStore(),
      }),
    );
    expect(registeredRoutes(app)).toEqual(
      [...SPARK_RUN_ROUTES, ...HOSTED_RUN_ROUTES, ...HOSTED_PROVIDER_ROUTES].sort(),
    );
  });

  it('lets an agent token reach exactly the agent routes, and its owner manage it', () => {
    const settings = { agent: null, workDir: null, repositories: [], testAgent: false };
    const runs = express();
    runs.use(
      '/api',
      agentRunRoutes({
        db: {} as Db,
        workspaceId: 'w',
        hostedMode: true,
        settings,
        secrets: { get: async () => null },
        cloneRoot: '/nonexistent',
        publicHost: 'spark.example.com',
      }),
    );
    expect(registeredRoutes(runs)).toEqual([...AGENT_ROUTES].sort());
    const tokens = express();
    tokens.use(
      '/api',
      agentTokenRoutes({ db: {} as Db, workspaceId: 'w', settings, secrets: memorySecretStore() }),
    );
    expect(registeredRoutes(tokens)).toEqual(
      COOKIE_ONLY_ROUTES.filter((route) => route.includes('/agent-tokens')).sort(),
    );
  });
});
