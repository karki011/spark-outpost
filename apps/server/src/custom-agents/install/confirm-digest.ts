import { createHash } from 'node:crypto';
import type { AcpRegistryEntry } from '@spark-outpost/contracts';
import type { InstallPlan } from './plan-schema.ts';

function sortedKeys(_key: string, value: unknown): unknown {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return value;
  return Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)));
}

export function confirmDigest(
  plan: InstallPlan,
  { license, license_url }: Pick<AcpRegistryEntry, 'license' | 'license_url'>,
): string {
  const shown = JSON.stringify({ plan, license, license_url }, sortedKeys);
  return createHash('sha256').update(shown).digest('hex');
}
