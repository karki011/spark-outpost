import { worthHiding } from '../audit/worth-hiding.ts';
import { isSecretEnvName } from '../setup/environment.ts';

export interface SplitEnv {
  env: Record<string, string>;
  secrets: Record<string, string>;
}

function isSecretValue(name: string, value: string): boolean {
  return isSecretEnvName(name) || worthHiding(name, value);
}

export function splitAgentEnv(
  input: Readonly<Record<string, string | null>>,
  stored: Readonly<Record<string, string>>,
): SplitEnv {
  const split: SplitEnv = { env: {}, secrets: {} };
  for (const [name, value] of Object.entries(input)) {
    if (value === null) {
      const kept = stored[name];
      if (kept !== undefined) split.secrets[name] = kept;
    } else if (isSecretValue(name, value)) {
      split.secrets[name] = value;
    } else {
      split.env[name] = value;
    }
  }
  return split;
}
