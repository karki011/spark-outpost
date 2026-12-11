import type { CustomAgent } from '@spark-outpost/contracts';

export interface EnvRow {
  key: string;
  name: string;
  value: string;
  stored: boolean;
}

let nextKey = 0;

export function newEnvRow(name = '', value = ''): EnvRow {
  nextKey += 1;
  return { key: `env-${nextKey}`, name, value, stored: false };
}

export function envRows(agent: Pick<CustomAgent, 'env' | 'secretEnvKeys'> | null): EnvRow[] {
  if (!agent) return [];
  const plain = Object.entries(agent.env).map(([name, value]) => newEnvRow(name, value));
  const secret = agent.secretEnvKeys.map((name) => ({ ...newEnvRow(name), stored: true }));
  return [...plain, ...secret];
}

export function envMissingValue(rows: readonly EnvRow[]): string | null {
  const row = rows.find((entry) => entry.name.trim() && !entry.stored && entry.value === '');
  return row ? `Enter a value for ${row.name.trim()}.` : null;
}

export function envRequest(rows: readonly EnvRow[]): Record<string, string | null> {
  const env: Record<string, string | null> = {};
  for (const row of rows) {
    const name = row.name.trim();
    if (!name) continue;
    env[name] = row.stored && row.value === '' ? null : row.value;
  }
  return env;
}
