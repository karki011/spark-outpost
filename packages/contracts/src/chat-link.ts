export const SPARK_URL_SCHEME = 'spark-outpost';

export function sparkChatLink(conversationId: string, scheme: string = SPARK_URL_SCHEME): string {
  return `${scheme}://chat/${conversationId}`;
}

const CHAT_ID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

export function parseSparkChatLink(raw: string, scheme: string = SPARK_URL_SCHEME): string | null {
  if (!/^[a-z][a-z0-9-]*$/.test(scheme)) return null;
  return new RegExp(`^${scheme}://chat/(${CHAT_ID})$`).exec(raw)?.[1] ?? null;
}
