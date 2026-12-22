type Values = Readonly<Record<string, string>>;

export interface EnvUpdate {
  before: Values;
  after: Values;
  current: Values;
}

export function mergeUpdatedEnv({ before, after, current }: EnvUpdate): Record<string, string> {
  const merged: Record<string, string> = {};
  for (const [name, value] of Object.entries(current)) {
    if (value !== before[name]) merged[name] = value;
  }
  for (const [name, value] of Object.entries(after)) {
    if (name in merged) continue;
    const removedByUser = name in before && !(name in current);
    if (!removedByUser) merged[name] = value;
  }
  return merged;
}
