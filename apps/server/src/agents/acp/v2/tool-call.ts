import { parsePatch } from 'diff';
import { mentionsSecretFile } from '../../../audit/redact.ts';
import { objectFields } from '../object-fields.ts';

type Fields = Record<string, unknown>;

const kinds = new Set([
  'read',
  'edit',
  'delete',
  'move',
  'search',
  'execute',
  'think',
  'fetch',
  'switch_mode',
  'other',
]);
const statuses = new Set(['pending', 'in_progress', 'completed', 'failed']);
const blocks = new Set(['text', 'resource', 'resource_link', 'audio', 'image']);

export function supportedBlock(value: unknown): boolean {
  return blocks.has(String(objectFields(value).type));
}

function excerpt(change: Fields, patch: Fields): Fields | null {
  if (patch.format !== 'git_patch' || typeof patch.text !== 'string' || mentionsSecretFile(change))
    return null;
  try {
    const files = parsePatch(patch.text);
    if (files.length !== 1 || !files[0]?.hunks.length) return null;
    const lines = files[0].hunks.flatMap((hunk) => hunk.lines);
    const side = (prefix: string) =>
      lines
        .filter((line) => line.startsWith(prefix) || line.startsWith(' '))
        .map((line) => line.slice(1))
        .join('\n');
    return { oldText: change.operation === 'add' ? null : side('-'), newText: side('+') };
  } catch {
    return null;
  }
}

function toolContent(item: Fields, paths: Set<string>): Fields[] {
  if (item.type === 'content' && supportedBlock(item.content)) return [item];
  if (item.type === 'terminal' || item.type === 'session') return [item];
  if (item.type !== 'diff' || !Array.isArray(item.changes)) return [];
  const changes = item.changes.map(objectFields);
  const diffs: Fields[] = [];
  for (const change of changes) {
    if (typeof change.oldPath === 'string') paths.add(change.oldPath);
    if (typeof change.path !== 'string') continue;
    paths.add(change.path);
    const text = changes.length === 1 ? excerpt(change, objectFields(item.patch)) : null;
    if (text) diffs.push({ type: 'diff', path: change.path, ...text });
  }
  return diffs;
}

export function fromV2ToolCall(value: Fields): Fields {
  const result = Object.fromEntries(
    Object.entries(value).filter(([key, v]) => key !== 'capabilities' && v !== null),
  );
  if (typeof value.kind === 'string' && !kinds.has(value.kind)) result.kind = 'other';
  if (typeof value.status === 'string' && !statuses.has(value.status)) {
    if (value.status === 'cancelled') result.status = 'failed';
    else if (value.status === 'paused') result.status = 'in_progress';
    else delete result.status;
  }
  if (Array.isArray(value.content)) {
    const paths = new Set<string>();
    result.content = value.content.flatMap((item) => toolContent(objectFields(item), paths));
    const locations = Array.isArray(value.locations) ? value.locations : [];
    for (const location of locations) {
      const path = objectFields(location).path;
      if (typeof path === 'string') paths.delete(path);
    }
    if (paths.size) result.locations = [...locations, ...Array.from(paths, (path) => ({ path }))];
  }
  return result;
}
