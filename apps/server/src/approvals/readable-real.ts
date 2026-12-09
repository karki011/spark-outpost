import { realpath } from 'node:fs/promises';
import type { ApprovalRequest } from './decide.ts';
import { gatePaths as path, gateRelativeInside, nativeOrNull, toGatePath } from './gate-path.ts';
import { commandCwd } from './request-place.ts';
import { readCodexCommand, type CommandReading } from './powershell-read.ts';
import { parseShell, type ShellScript } from './shell-parse.ts';

const CLIMBS = /(?:^|\/)\.\.(?:\/|$)/;
const FOLLOWS_LINKS: Readonly<Record<string, RegExp>> = {
  find: /^-(?:L|H|follow)$/,
  tree: /^-[a-zA-Z]*l/,
  ls: /^-[a-zA-Z]*L/,
  du: /^-[a-zA-Z]*L/,
};

function followsLinks(script: ShellScript | null): boolean {
  return (script?.commands ?? []).some((command) => {
    const [program, ...args] = command.words.map((word) => word.text);
    const flags = FOLLOWS_LINKS[program ?? ''];
    return flags !== undefined && args.some((arg) => flags.test(arg));
  });
}
const MISSING = Symbol('missing');

async function realOrMissing(target: string): Promise<string | null | typeof MISSING> {
  const native = nativeOrNull(target);
  if (native === null) return null;
  try {
    return toGatePath(await realpath(native));
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT' ? MISSING : null;
  }
}

async function realTarget(raw: string): Promise<string | null> {
  const found = await realOrMissing(raw);
  if (found !== MISSING) return found;
  if (CLIMBS.test(raw)) return null;
  let missing = path.resolve(raw);
  while (path.dirname(missing) !== missing) {
    const parent = path.dirname(missing);
    const real = await realOrMissing(parent);
    if (real === null) return null;
    if (real !== MISSING) return path.join(real, path.relative(parent, path.resolve(raw)));
    missing = parent;
  }
  return null;
}

function within(folders: readonly string[], target: string): boolean {
  return folders.some((folder) => folder === target || gateRelativeInside(folder, target) !== null);
}

function rawPath(request: ApprovalRequest, word: string): string {
  if (word === '~' || word.startsWith('~/')) return `${request.home}${word.slice(1)}`;
  return path.isAbsolute(word) ? word : `${commandCwd(request)}/${word}`;
}

function shellWords(script: ShellScript | null): string[] {
  if (!script) return [];
  const words = script.commands.flatMap((command) => command.words);
  const targets = script.redirects.flatMap((redirect) => redirect.target ?? []);
  return [...words, ...targets]
    .filter((word) => !word.dynamic)
    .map((word) =>
      word.text.startsWith('-') ? word.text.slice(word.text.indexOf('=') + 1) : word.text,
    )
    .filter((text) => text !== '' && !text.startsWith('-'));
}

function mayReach(request: ApprovalRequest, command: string | null, folders: readonly string[]) {
  if (request.paths.length > 0 || within(folders, commandCwd(request))) return true;
  return command !== null && folders.some((folder) => command.includes(path.basename(folder)));
}

async function escapes(
  request: ApprovalRequest,
  candidates: readonly string[],
  lexical: readonly string[],
  real: readonly string[],
): Promise<boolean> {
  for (const candidate of candidates) {
    const raw = rawPath(request, candidate);
    if (!within([...lexical, ...real], path.resolve(raw))) continue;
    const target = await realTarget(raw);
    if (target === null || !within(real, target)) return true;
  }
  return false;
}

async function realReadable(
  request: ApprovalRequest,
  readAs: string | null,
): Promise<ApprovalRequest> {
  const lexical = request.readable ?? [];
  if (lexical.length === 0) return request;
  const real = await Promise.all(
    lexical.map(async (folder) => {
      const found = await realOrMissing(folder);
      return typeof found === 'string' ? found : folder;
    }),
  );
  const command = readAs ?? request.command ?? null;
  if (!mayReach(request, command, [...lexical, ...real])) return request;
  const script = request.kind === 'execute' ? await parseShell(command) : null;
  const candidates = [...request.paths, ...shellWords(script)];
  const touched = candidates.some((word) =>
    within([...lexical, ...real], path.resolve(rawPath(request, word))),
  );
  if (touched && followsLinks(script)) return { ...request, readable: [] };
  return (await escapes(request, candidates, lexical, real))
    ? { ...request, readable: [] }
    : request;
}

function withReadable(request: ApprovalRequest, readable: readonly string[] = []) {
  if (readable.length === 0) return request;
  return { ...request, readable: [...new Set([...(request.readable ?? []), ...readable])] };
}

export async function readGrantedCommand(
  given: ApprovalRequest,
  readable: readonly string[] | undefined,
  powershell: boolean,
): Promise<CommandReading> {
  const reading = await readCodexCommand(withReadable(given, readable), powershell);
  return { ...reading, request: await realReadable(reading.request, reading.readAs) };
}
