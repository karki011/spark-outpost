import type { Orchestration } from '@spark-outpost/contracts';
import type { Lease } from '../persistence/jobs.ts';
import type { NewChild } from '../persistence/orchestrations.ts';

export interface RunChildren {
  startChildRun(child: NewChild, leaseSeconds: number): Promise<Lease>;
  orchestration(runId: string): Promise<Orchestration | null>;
}
