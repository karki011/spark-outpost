import { z } from 'zod';
import { customAgentSecret, type SecretStore } from '../setup/secrets.ts';

const storedSecretsSchema = z.record(z.string(), z.string());

export async function readAgentSecrets(
  secrets: Pick<SecretStore, 'get'>,
  agentId: string,
): Promise<Record<string, string>> {
  const raw = await secrets.get(customAgentSecret(agentId));
  if (!raw) return {};
  try {
    const parsed = storedSecretsSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : {};
  } catch {
    return {};
  }
}

export async function saveAgentSecrets(
  secrets: Pick<SecretStore, 'set' | 'delete'>,
  agentId: string,
  values: Readonly<Record<string, string>>,
): Promise<void> {
  if (Object.keys(values).length === 0) await secrets.delete(customAgentSecret(agentId));
  else await secrets.set(customAgentSecret(agentId), JSON.stringify(values));
}
