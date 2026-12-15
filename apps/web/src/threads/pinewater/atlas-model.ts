import type { ThreadStatus, CampThreadRow } from '@spark-outpost/contracts';

export interface Lodge {
  id: string;
  name: string;
  chats: CampThreadRow[];
}
export function lodgesFor(rows: CampThreadRow[], projects: readonly CampThreadRow['camp'][] = []) {
  const camps = new Map<string, Lodge>();
  for (const { id, name } of projects) camps.set(id, { id, name, chats: [] });
  for (const row of rows) {
    let camp = camps.get(row.camp.id);
    if (!camp) {
      camp = { ...row.camp, chats: [] };
      camps.set(camp.id, camp);
    }
    camp.chats.push(row);
  }
  return [...camps.values()].sort(
    (a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
  );
}
const priorities: ThreadStatus[] = ['needs_you', 'working', 'ready_for_review', 'held', 'done'];
export function atlasLayout(camps: Lodge[], narrow = false) {
  const columns = Math.min(
    Math.max(1, camps.length),
    Math.ceil(Math.sqrt(Math.max(1, camps.length) * (narrow ? 0.5 : 1.15))),
  );
  const lines = Math.max(1, Math.ceil(camps.length / columns));
  const width = columns * 315 + 120;
  const height = lines * 296 + 160;
  const sites = camps.map((camp, i) => {
    const line = Math.floor(i / columns);
    const across = Math.min(columns, camps.length - line * columns);
    const x = width / 2 + ((i % columns) - (across - 1) / 2) * 315 + (line % 2 ? 25 : -12);
    const y = height / 2 + (line - (lines - 1) / 2) * 296 - 34 + (i % 2 ? 26 : -26);
    const chats = [...camp.chats].sort(
      (a, b) => priorities.indexOf(a.status) - priorities.indexOf(b.status),
    );
    return { ...camp, x, y, chats };
  });
  const owners = new Map<string, number>();
  sites.forEach((site, i) => site.chats.forEach((row) => owners.set(row.id, i)));
  const links = new Map<string, { source: number; target: number; count: number }>();
  sites.forEach((site, target) => {
    for (const row of site.chats) {
      if (!row.startedBy || row.startedByYou) continue;
      const source = owners.get(row.startedBy.id);
      if (source === undefined || source === target) continue;
      const key = source + '-' + target;
      const link = links.get(key);
      if (link) link.count++;
      else links.set(key, { source, target, count: 1 });
    }
  });
  return { width, height, sites, links: [...links.values()] };
}
export type AtlasLayout = ReturnType<typeof atlasLayout>;
