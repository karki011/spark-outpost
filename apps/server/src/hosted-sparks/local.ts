import { hostname } from 'node:os';
import type { Config } from '../config.ts';
import { macNameOf } from '../remote-sparks/routes.ts';
import { createHostedSparks, type HostedSparks, type HostedSparksDeps } from './service.ts';

type LocalDeps = Pick<HostedSparksDeps, 'db' | 'workspaceId' | 'secrets'>;

export function localHostedSparks(
  config: Pick<Config, 'SPARK_HOSTED_SPARK_LOOPBACK'>,
  hosted: unknown,
  deps: LocalDeps,
): { hostedSparks: HostedSparks | null; hostedSparkLoopback: boolean } {
  return {
    hostedSparks: hosted
      ? null
      : createHostedSparks({ ...deps, fetch, deviceName: macNameOf(hostname()) }),
    hostedSparkLoopback: config.SPARK_HOSTED_SPARK_LOOPBACK,
  };
}
