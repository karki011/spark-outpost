import { RENAMED_TITLE_MAX_LENGTH, clipAtWord } from '@spark-outpost/contracts';
import { DEFAULT_SESSION_NAME } from '../agents/acp/session-name.ts';
import { redactSecrets } from '../audit/redact-stream.ts';
import type { ProviderOutput } from '../providers/provider.ts';
import type { LiveTitle } from './auto-title.ts';

const flatten = (text: string) =>
  text
    .replace(/\p{Cf}/gu, '')
    .replace(/[\p{Cc}\s]+/gu, ' ')
    .trim();

export function cleanSessionTitle(raw: string, secretValues: readonly string[]): string | null {
  const redacted = flatten(redactSecrets(flatten(raw), secretValues));
  const title = clipAtWord(redacted, RENAMED_TITLE_MAX_LENGTH);
  return title === '' ? null : title;
}

interface TitledChat {
  userTitle?: string | null;
}

export function userTitleToSend(chat: TitledChat): { sessionTitle?: string } {
  return chat.userTitle ? { sessionTitle: chat.userTitle } : {};
}

export interface SessionTitleWatch {
  see(output: ProviderOutput): Promise<void>;
  latest(): string | null;
}

type ReportedTitle = (title: string) => Promise<LiveTitle>;

function writeFailed(error: unknown): null {
  console.error('Could not show the session title on the chat', error);
  return null;
}

export function createSessionTitleWatch(
  secretValues: readonly string[],
  sent: { sessionTitle?: string },
  reported?: ReportedTitle,
): SessionTitleWatch {
  const echoes = new Set(
    [DEFAULT_SESSION_NAME, sent.sessionTitle].map((name) => flatten(name ?? '')),
  );
  let latest: string | null = null;
  let settled: string | null = null;
  return {
    async see(output) {
      if (output.kind !== 'session_title') return;
      const title = cleanSessionTitle(output.title, secretValues);
      if (title === null || echoes.has(title) || title === settled) return;
      const decided = reported ? await reported(title).catch(writeFailed) : 'show';
      if (decided !== null) settled = title;
      if (decided !== 'echo') latest = title;
    },
    latest: () => latest,
  };
}
