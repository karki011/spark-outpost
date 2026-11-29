import type { PushTestResult } from '@spark-outpost/contracts';
import type { RequestHandler, Router } from 'express';
import type { Db } from '../persistence/db.ts';
import { remoteGateway } from './gateway.ts';
import { Pairings } from './pairing.ts';
import { PasskeyChallenges } from './passkey-challenges.ts';
import { pushKeys, type PushKeys } from './push-keys.ts';
import { generateVapidKeys } from './push-send.ts';
import { remoteRoutes } from './routes.ts';
import type { RunCommand } from '../setup/command.ts';
import type { SecretStore } from '../setup/secrets.ts';
import { loopbackListening } from './loopback-port.ts';
import { DeviceStreams } from './streams.ts';
import { tailscaleServe } from './tailscale.ts';
import { tailscaleCli } from './tailscale-cli.ts';
import { StepUpGrants } from './step-up-grants.ts';

const LOOPBACK_CHECK_MS = 500;

export interface RemoteAccessDeps {
  db: Db;
  workspaceId: string;
  port: number;
  webRoot?: string | undefined;
  runCommand: RunCommand;
  loginShell: string | null;
  secrets: SecretStore;
  pushKeys?: PushKeys;
  pushTest?: ((deviceId: string) => Promise<PushTestResult>) | undefined;
  pairingAttemptsPerMinute?: number;
}

export interface RemoteAccessParts {
  guard(local: readonly RequestHandler[]): RequestHandler;
  bodyGuard: RequestHandler;
  routes: Router;
  reconcile(): Promise<void>;
}

export function remoteAccessParts(deps: RemoteAccessDeps): RemoteAccessParts {
  const streams = new DeviceStreams();
  const grants = new StepUpGrants();
  const gateway = remoteGateway({ ...deps, streams, grants });
  const tailscale = tailscaleServe({
    db: deps.db,
    workspaceId: deps.workspaceId,
    port: deps.port,
    cli: tailscaleCli(deps.runCommand, deps.loginShell),
    listening: loopbackListening(LOOPBACK_CHECK_MS),
    streams,
  });
  return {
    guard: gateway.guard,
    bodyGuard: gateway.bodyGuard,
    routes: remoteRoutes({
      db: deps.db,
      workspaceId: deps.workspaceId,
      port: deps.port,
      pairings: new Pairings(Date.now, deps.pairingAttemptsPerMinute),
      challenges: new PasskeyChallenges(),
      grants,
      streams,
      tailscale,
      pushKeys: deps.pushKeys ?? pushKeys(deps.secrets, generateVapidKeys),
      pushTest: deps.pushTest,
      attemptsPerMinute: deps.pairingAttemptsPerMinute,
    }),
    reconcile: tailscale.reconcile,
  };
}
