import { parsePatch } from 'diff';
import { mentionsSecretFile } from '../../../audit/redact.ts';
import { objectFields } from '../object-fields.ts';
import { CANCELLED_TOOL_META } from '../tool-titles.ts';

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

type PatchFile = ReturnType<typeof parsePatch>[number];

function patchFiles(patch: Fields): PatchFile[] {
  if (patch.format !== 'git_patch' || typeof patch.text !== 'string') return [];
  try {
    return parsePatch(patch.text).filter((file) => file.hunks.length > 0);
  } catch {
    return [];
  }
}

function names(file: PatchFile, path: string): boolean {
  return [file.newFileName, file.oldFileName].some((name) => {
    if (!name || name === '/dev/null') return false;
    const relative = name.replace(/^[ab]\//, '');
    return path === relative || path.endsWith(`/${relative}`);
  });
}

function fileOf(files: readonly PatchFile[], change: Fields, only: boolean): PatchFile | null {
  if (only) return files.length === 1 ? files[0]! : null;
  const matches = files.filter((file) => names(file, String(change.path)));
  return matches.length === 1 ? matches[0]! : null;
}

function excerpt(change: Fields, file: PatchFile | null): Fields | null {
  if (!file || mentionsSecretFile(change)) return null;
  const lines = file.hunks.flatMap((hunk) => hunk.lines);
  const side = (prefix: string) =>
    lines
      .filter((line) => line.startsWith(prefix) || line.startsWith(' '))
      .map((line) => line.slice(1))
      .join('\n');
  return { oldText: change.operation === 'add' ? null : side('-'), newText: side('+') };
}

function toolContent(item: Fields, paths: Set<string>): Fields[] {
  if (item.type === 'content' && supportedBlock(item.content)) return [item];
  if (item.type === 'terminal' || item.type === 'session') return [item];
  if (item.type !== 'diff' || !Array.isArray(item.changes)) return [];
  const changes = item.changes.map(objectFields);
  const files = patchFiles(objectFields(item.patch));
  const diffs: Fields[] = [];
  for (const change of changes) {
    if (typeof change.oldPath === 'string') paths.add(change.oldPath);
    if (typeof change.path !== 'string') continue;
    paths.add(change.path);
    const text = excerpt(change, fileOf(files, change, changes.length === 1));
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
    if (value.status === 'cancelled') {
      result.status = 'failed';
      result._meta = { ...objectFields(value._meta), [CANCELLED_TOOL_META]: true };
    } else if (value.status === 'paused') result.status = 'in_progress';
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
