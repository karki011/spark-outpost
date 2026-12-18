import type { ConversationSummary } from '@spark-outpost/contracts';

export interface CampList {
  rows: ConversationSummary[];
  nested: ReadonlySet<string>;
}

export function nestThreads(
  rows: readonly ConversationSummary[],
  campConversationId: string | null | undefined,
): CampList {
  const present = new Set(rows.map((row) => row.id));
  const children = new Map<string, ConversationSummary[]>();
  const tops: ConversationSummary[] = [];
  for (const row of rows) {
    const parentId = row.parent?.id ?? null;
    const under =
      parentId !== null && (parentId === campConversationId || present.has(parentId))
        ? parentId
        : null;
    if (under === null) {
      tops.push(row);
      continue;
    }
    children.set(under, [...(children.get(under) ?? []), row]);
  }
  const nested = new Set<string>();
  const out: ConversationSummary[] = [];
  const take = (parentId: string) => {
    for (const child of children.get(parentId) ?? []) {
      nested.add(child.id);
      out.push(child);
    }
  };
  if (campConversationId != null) take(campConversationId);
  for (const row of tops) {
    out.push(row);
    take(row.id);
  }
  for (const row of rows) {
    if (!out.some((shown) => shown.id === row.id)) out.push(row);
  }
  return { rows: out, nested };
}

export interface CampLists {
  pinned: CampList;
  rest: CampList;
}

export function nestCamp(
  pinned: readonly ConversationSummary[],
  rest: readonly ConversationSummary[],
  campConversationId: string | null | undefined,
): CampLists {
  const family = new Set(
    pinned.flatMap((row) => (row.parent ? [row.id, row.parent.id] : [row.id])),
  );
  const follows = (row: ConversationSummary) =>
    family.has(row.id) ||
    (row.parent != null && (row.parent.id === campConversationId || family.has(row.parent.id)));
  return {
    pinned: nestThreads([...pinned, ...rest.filter(follows)], campConversationId),
    rest: nestThreads(
      rest.filter((row) => !follows(row)),
      campConversationId,
    ),
  };
}
