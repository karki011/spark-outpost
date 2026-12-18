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
  const seen = new Set<string>();
  const take = (roots: ConversationSummary[], indent: boolean) => {
    const stack = roots.toReversed();
    while (stack.length) {
      const row = stack.pop()!;
      if (seen.has(row.id)) continue;
      seen.add(row.id);
      if (indent || (row.parent && present.has(row.parent.id))) nested.add(row.id);
      out.push(row);
      const subs = children.get(row.id);
      if (subs) stack.push(...subs.toReversed());
    }
  };
  if (campConversationId != null) take(children.get(campConversationId) ?? [], true);
  take(tops, false);
  take([...rows], false);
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
  const family = new Set<string>();
  const links = new Map<string, string[]>();
  const connect = (a: string, b: string) => {
    const group = links.get(a);
    if (group) group.push(b);
    else links.set(a, [b]);
  };
  for (const row of [...pinned, ...rest]) {
    if (!row.parent) continue;
    connect(row.id, row.parent.id);
    connect(row.parent.id, row.id);
  }
  const pending = pinned.map((row) => row.id);
  if (campConversationId) pending.push(campConversationId);
  while (pending.length) {
    const id = pending.pop()!;
    if (family.has(id)) continue;
    family.add(id);
    for (const related of links.get(id) ?? []) pending.push(related);
  }
  const follows = (row: ConversationSummary) => family.has(row.id);
  return {
    pinned: nestThreads([...pinned, ...rest.filter(follows)], campConversationId),
    rest: nestThreads(
      rest.filter((row) => !follows(row)),
      campConversationId,
    ),
  };
}
