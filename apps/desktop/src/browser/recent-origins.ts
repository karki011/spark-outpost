import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const FILE_NAME = 'browser-origins.json';
const CHATS_MAX = 200;

export interface RecentOrigins {
  get(chatId: string): string | null;
  note(chatId: string, origin: string): void;
}

function parse(text: string): Map<string, string> {
  try {
    const value: unknown = JSON.parse(text);
    if (value === null || typeof value !== 'object') return new Map();
    return new Map(
      Object.entries(value).filter(
        (entry): entry is [string, string] => typeof entry[1] === 'string',
      ),
    );
  } catch {
    return new Map();
  }
}

export async function loadRecentOrigins(
  userData: string,
  log: (line: string) => void,
): Promise<RecentOrigins> {
  const file = path.join(userData, FILE_NAME);
  const origins = parse(await readFile(file, 'utf8').catch(() => '{}'));
  let saving = Promise.resolve();
  return {
    get: (chatId) => origins.get(chatId) ?? null,
    note(chatId, origin) {
      if (origins.get(chatId) === origin) return;
      origins.delete(chatId);
      origins.set(chatId, origin);
      while (origins.size > CHATS_MAX) origins.delete(origins.keys().next().value!);
      const text = JSON.stringify(Object.fromEntries(origins));
      saving = saving
        .then(() => writeFile(file, text, { mode: 0o600 }))
        .catch((error: Error) => log(`Could not save recent origins: ${error.message}`));
    },
  };
}
