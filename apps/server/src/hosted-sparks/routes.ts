import { Router } from 'express';
import {
  HOSTED_ADDRESS_PROBLEMS,
  HOSTED_SPARKS_MAX,
  addHostedSparkRequestSchema,
  newRunOptionsSchema,
  parseHostedAddress,
  type HostedSparkList,
  type HostedSparkSignOut,
} from '@spark-outpost/contracts';
import { BadRequestError, paramId, parseBody } from '../api/validation.ts';
import type { Db } from '../persistence/db.ts';
import { remoteAccess } from '../remote/store.ts';
import { HostedSparkError } from './client.ts';
import { HostedSparkMissingError, type HostedSparks } from './service.ts';
import { HostedSparkTakenError, addHostedSpark, listHostedSparks } from './store.ts';

export interface HostedSparkRouteDeps {
  db: Db;
  workspaceId: string;
  hostedSparks?: HostedSparks | null;
  hostedSparkLoopback?: boolean;
}

const NOT_REVOKED = (name: string) =>
  `Spark deleted the sign-in here, but ${name} didn’t confirm it. An admin of that Spark can end it.`;

export function hostedSparkErrorStatus(error: unknown): { status: number; message: string } | null {
  if (error instanceof HostedSparkMissingError) return { status: 404, message: error.message };
  if (error instanceof HostedSparkTakenError) return { status: 409, message: error.message };
  if (!(error instanceof HostedSparkError)) return null;
  if (error.kind === 'signed-out') return { status: 409, message: error.message };
  if (error.kind === 'refused' && error.status !== null && [403, 404, 409].includes(error.status)) {
    return { status: error.status, message: error.message };
  }
  return { status: 502, message: error.message };
}

export function hostedSparkRoutes(deps: HostedSparkRouteDeps): Router {
  const router = Router();
  const { db, workspaceId } = deps;
  const need = (): HostedSparks => {
    if (!deps.hostedSparks) throw new BadRequestError('Hosted Sparks are not available here.');
    return deps.hostedSparks;
  };

  router.get('/hosted-sparks', async (_req, res) => {
    const body: HostedSparkList = { connections: deps.hostedSparks ? await need().list() : [] };
    res.json(body);
  });

  router.post('/hosted-sparks', async (req, res) => {
    const sparks = need();
    const { address } = parseBody(addHostedSparkRequestSchema, req);
    const own = (await remoteAccess(db, workspaceId)).hostname;
    const parsed = parseHostedAddress(address, {
      ownHostname: own,
      allowLoopback: deps.hostedSparkLoopback === true,
    });
    if (!parsed.ok) throw new BadRequestError(HOSTED_ADDRESS_PROBLEMS[parsed.problem]);
    if ((await listHostedSparks(db, workspaceId)).length >= HOSTED_SPARKS_MAX) {
      throw new BadRequestError(`Spark keeps up to ${HOSTED_SPARKS_MAX} hosted Sparks.`);
    }
    const row = await addHostedSpark(db, workspaceId, {
      origin: parsed.origin,
      name: parsed.hostname.slice(0, 60),
    });
    res.status(201).json(await sparks.get(row.id));
  });

  router.post('/hosted-sparks/:id/sign-in', async (req, res) => {
    res.json(await need().signIn(paramId(req)));
  });

  router.delete('/hosted-sparks/:id/sign-in', async (req, res) => {
    res.json(await need().cancelSignIn(paramId(req)));
  });

  router.post('/hosted-sparks/:id/check', async (req, res) => {
    res.json(await need().check(paramId(req)));
  });

  router.get('/hosted-sparks/:id/options', async (req, res) => {
    res.json(await need().call(paramId(req), '/api/spark-run/new-run', newRunOptionsSchema));
  });

  router.post('/hosted-sparks/:id/sign-out', async (req, res) => {
    const sparks = need();
    const { spark, revoked } = await sparks.signOut(paramId(req));
    const body: HostedSparkSignOut = { spark, message: revoked ? null : NOT_REVOKED(spark.name) };
    res.json(body);
  });

  router.delete('/hosted-sparks/:id', async (req, res) => {
    const sparks = need();
    const id = paramId(req);
    const { name } = await sparks.get(id);
    const { revoked } = await sparks.remove(id);
    const body: HostedSparkSignOut = { spark: null, message: revoked ? null : NOT_REVOKED(name) };
    res.json(body);
  });

  return router;
}
