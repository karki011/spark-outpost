import type { HostedProviderId } from '@spark-outpost/contracts';
import { ProviderError } from '../providers/provider.ts';
import type { SecretStore } from '../setup/secrets.ts';
import { inheritedEnvironment } from '../agents/acp/inherited-env.ts';
import { zaiAuthEnvironment } from '../agents/acp/zai.ts';
import { agentUser } from './agent-user.ts';

export const HOSTED_CLAUDE_SECRET = 'hosted:claude';
export const HOSTED_ZAI_SECRET = 'hosted:zai';
export const HOSTED_GIT_SECRET = 'hosted:git';

export const HOSTED_PROVIDER_SECRETS = {
  claude: HOSTED_CLAUDE_SECRET,
  zai: HOSTED_ZAI_SECRET,
} as const satisfies Record<HostedProviderId, string>;

export const HOSTED_KEY_ID_SECRETS = {
  claude: 'hosted:claude:key-id',
  zai: 'hosted:zai:key-id',
} as const satisfies Record<HostedProviderId, string>;

const OAUTH_TOKEN = /^sk-ant-oat/;

export const NO_HOSTED_CLAUDE_KEY =
  'This Spark has no Claude key yet. An admin adds one in AI providers.';
export const NO_HOSTED_ZAI_KEY =
  'This Spark has no Z.ai key yet. An admin adds one in AI providers.';

export const NO_HOSTED_KEY: Readonly<Record<HostedProviderId, string>> = {
  claude: NO_HOSTED_CLAUDE_KEY,
  zai: NO_HOSTED_ZAI_KEY,
};

export function claudeAuthEnvironment(key: string): Record<string, string> {
  return OAUTH_TOKEN.test(key) ? { CLAUDE_CODE_OAUTH_TOKEN: key } : { ANTHROPIC_API_KEY: key };
}

const AUTH_ENVIRONMENT: Readonly<
  Record<HostedProviderId, (key: string) => Record<string, string>>
> = { claude: claudeAuthEnvironment, zai: zaiAuthEnvironment };

export function isHostedProvider(id: string): id is HostedProviderId {
  return id === 'claude' || id === 'zai';
}

export async function hostedAgentEnvironment(
  provider: HostedProviderId,
  secrets: Pick<SecretStore, 'get'> | undefined,
  own: Record<string, string> | undefined,
  parent: NodeJS.ProcessEnv = process.env,
): Promise<Record<string, string>> {
  const key = await secrets?.get(HOSTED_PROVIDER_SECRETS[provider]).catch(() => null);
  if (!key) throw new ProviderError(NO_HOSTED_KEY[provider]);
  return {
    ...(own ?? inheritedEnvironment(parent)),
    ...AUTH_ENVIRONMENT[provider](key),
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
  };
}

export async function hostedCredentialRevision(
  secrets: Pick<SecretStore, 'get'> | undefined,
  provider: string,
): Promise<string | null> {
  if (!agentUser() || !isHostedProvider(provider)) return null;
  return (await secrets?.get(HOSTED_KEY_ID_SECRETS[provider]).catch(() => null)) ?? null;
}
