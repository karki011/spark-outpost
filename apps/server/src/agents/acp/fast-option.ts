import type { ProviderId } from '@spark-outpost/contracts';

export const CLAUDE_FAST_OPTION = 'fast';
export const CODEX_FAST_OPTION = 'fast-mode';

const FAST_OPTIONS: Readonly<Record<ProviderId, string | null>> = {
  claude: CLAUDE_FAST_OPTION,
  zai: CLAUDE_FAST_OPTION,
  custom: CLAUDE_FAST_OPTION,
  codex: CODEX_FAST_OPTION,
  acp: null,
};

export function fastOptionOf(provider: string): string | null {
  return Object.hasOwn(FAST_OPTIONS, provider) ? FAST_OPTIONS[provider as ProviderId] : null;
}
