export const PROCESS_LIST_MAX_BYTES = 32 * 1024 * 1024;

let unread = false;

export function processListRead(): void {
  unread = false;
}

export function processListUnread(error: unknown): void {
  if (unread) return;
  unread = true;
  const { code } = error as NodeJS.ErrnoException;
  console.warn(
    `Could not read the list of running processes (${code ?? 'unknown error'}); stopping a command may leave its child processes running.`,
  );
}
