import { freshUpdate, type AttentionItem, type CampThreadRow } from '@spark-outpost/contracts';

export function lookoutResults(rows: readonly CampThreadRow[], items: readonly AttentionItem[]) {
  const chats = new Map(rows.map((row) => [row.id, row]));
  const latest = new Map<string, AttentionItem>();
  for (const item of items) {
    const id = item.conversationId;
    if (!id || !chats.has(id) || !freshUpdate(item) || item.setAsideAt) continue;
    if (
      item.kind !== 'run-done' &&
      item.kind !== 'run-failed' &&
      item.kind !== 'pr-check' &&
      item.kind !== 'pr-clean'
    )
      continue;
    const previous = latest.get(id);
    if (!previous || previous.at < item.at) latest.set(id, item);
  }
  return Array.from(latest, ([id, item]) => {
    const outcome = item.kind === 'run-failed' ? 'Failed' : 'Finished';
    const label =
      item.kind === 'pr-check'
        ? (item.detail ?? 'PR follow-up')
        : item.kind === 'pr-clean'
          ? 'PR checks passed'
          : item.schedule
            ? item.schedule.name + ' · ' + outcome
            : outcome;
    return { chat: chats.get(id)!, kind: item.kind, at: item.at, label };
  }).sort((a, b) => b.at.localeCompare(a.at));
}
