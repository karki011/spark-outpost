import { ProviderError } from '../providers/provider.ts';
import type { SecretStore } from '../setup/secrets.ts';
import { inheritedEnvironment } from '../agents/acp/inherited-env.ts';

export const HOSTED_CLAUDE_SECRET = 'hosted:claude';
export const HOSTED_GIT_SECRET = 'hosted:git';

const OAUTH_TOKEN = /^sk-ant-oat/;

export const NO_HOSTED_CLAUDE_KEY =
  'This Spark has no Claude key yet. The person who runs it sets one with the set-secret command in infra/hosted/README.md.';

export function claudeAuthEnvironment(key: string): Record<string, string> {
  return OAUTH_TOKEN.test(key) ? { CLAUDE_CODE_OAUTH_TOKEN: key } : { ANTHROPIC_API_KEY: key };
}

export async function hostedClaudeEnvironment(
  secrets: Pick<SecretStore, 'get'> | undefined,
  own: Record<string, string> | undefined,
  parent: NodeJS.ProcessEnv = process.env,
): Promise<Record<string, string>> {
  const key = await secrets?.get(HOSTED_CLAUDE_SECRET).catch(() => null);
  if (!key) throw new ProviderError(NO_HOSTED_CLAUDE_KEY);
  return {
    ...(own ?? inheritedEnvironment(parent)),
    ...claudeAuthEnvironment(key),
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
  };
}
