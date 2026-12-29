import type { ApprovalRequest, DecideOptions } from './decide.ts';
import { hostingRead } from './git-commands.ts';
import { gatePaths as path, gateRelativeInside } from './gate-path.ts';
import { grepRecurses, grepTargets } from './read-operands.ts';
import { commandCwd, partPlace } from './request-place.ts';
import type { ShellCommand, ShellScript, ShellWord } from './shell-parse.ts';
import type { RedirectKind } from './shell-parts.ts';
import { routineRead } from './routine-reads.ts';
import { ALLOWED_REASONS } from '@spark-outpost/contracts';
import { onlyReads, type ShellView } from './shell-view.ts';

export const REVIEW_ONLY_READS = 'A pull request review only reads';
const READS_INSIDE = `${REVIEW_ONLY_READS} inside this run’s folder`;
const RESEARCH_HINT = 'To read another repository, use spark_research_repo';

export const READS_ONLY_REASON = `${REVIEW_ONLY_READS}: this command is not one Spark knows to be read-only`;
export const READS_OUTSIDE_REASON = `${READS_INSIDE}: this command reads outside it. ${RESEARCH_HINT}`;

const READ_REDIRECTS: ReadonlySet<RedirectKind> = new Set(['quiet', 'reads']);
const READ_TOOL_KINDS: ReadonlySet<string> = new Set(['read', 'search']);

function readTool(request: ApprovalRequest): boolean {
  return request.kind === 'other' && READ_TOOL_KINDS.has(request.toolKind ?? '');
}

function readToolRefusal(request: ApprovalRequest): string | null {
  const at = partPlace(request);
  const inside = request.paths.length > 0 && request.paths.every((target) => at.inside(target));
  return inside ? null : READS_OUTSIDE_REASON;
}

const GREPS = new Set(['grep', 'egrep', 'fgrep']);
const FOLLOWS_LINKS = /^(?:--dereference-recursive|-[a-zA-Z]*[ROS][a-zA-Z]*)$/;
const CLIMBS = /(?:^|\/)\.\.(?:\/|$)/;

function inReadable(request: ApprovalRequest, word: ShellWord): boolean {
  if (word.glob || CLIMBS.test(word.text)) return false;
  const target = path.resolve(commandCwd(request), word.text);
  return (request.readable ?? []).some(
    (folder) => folder === target || gateRelativeInside(folder, target) !== null,
  );
}

function readableGrep(request: ApprovalRequest, command: ShellCommand): boolean {
  const [program = '', ...args] = command.words.map((word) => word.text);
  if (!GREPS.has(program) || !grepRecurses(args) || args.some((arg) => FOLLOWS_LINKS.test(arg))) {
    return false;
  }
  const targets = grepTargets(args);
  if (targets === null || targets.length === 0) return false;
  const byText = new Map(command.words.map((word) => [word.text, word]));
  return targets.every((target) => {
    const word = byText.get(target);
    return word !== undefined && inReadable(request, word);
  });
}

const FIELD_FLAGS = new Set(['-F', '--field']);

function readsLocalFile(args: readonly string[]): boolean {
  return args.some(
    (arg, index) =>
      arg === '--input' ||
      arg.startsWith('--input=') ||
      /^(?:-F|--field=).*=@/.test(arg) ||
      (FIELD_FLAGS.has(args[index - 1] ?? '') && arg.includes('=@')),
  );
}

function reviewHostingRead(program: string, args: readonly string[]): boolean {
  return program === 'gh' && hostingRead([program, ...args]) && !readsLocalFile(args);
}

function reviewPartReads(request: ApprovalRequest, command: ShellCommand): boolean {
  if (command.assigns || command.words.some((word) => word.dynamic)) return false;
  const [program = '', ...args] = command.words.map((word) => word.text);
  return reviewHostingRead(program, args) || readableGrep(request, command);
}

function spoken(command: string): string {
  return `“${command}”`;
}

const CHANGE_DIRS = new Set(['cd', 'pushd']);

function climbsAfterCd(script: ShellScript | null): boolean {
  const commands = script?.commands ?? [];
  const moved = commands.findIndex((command) => CHANGE_DIRS.has(command.words[0]?.text ?? ''));
  if (moved < 0) return false;
  const later = commands.slice(moved + 1).flatMap((command) => command.words);
  const targets = (script?.redirects ?? []).flatMap((redirect) => redirect.target ?? []);
  return [...later, ...targets].some((word) => CLIMBS.test(word.text));
}

function partReason(
  view: ShellView,
  command: ShellCommand,
  index: number,
  compound: boolean,
): string {
  const part = view.parts[index]!;
  if (view.passive[index] || CHANGE_DIRS.has(command.words[0]?.text ?? '')) {
    if (!compound) return READS_OUTSIDE_REASON;
    return `${READS_INSIDE}: ${spoken(part)} reads outside it. ${RESEARCH_HINT}`;
  }
  if (!compound) return READS_ONLY_REASON;
  return `${REVIEW_ONLY_READS}: ${spoken(part)} is not a command Spark knows to be read-only`;
}

function redirectReason(view: ShellView): string | null {
  const kind = view.redirects.find((found) => !READ_REDIRECTS.has(found));
  if (kind === undefined) return null;
  if (kind === 'reads_outside') return READS_OUTSIDE_REASON;
  if (kind.startsWith('writes_')) return `${REVIEW_ONLY_READS}: this command writes a file`;
  return `${REVIEW_ONLY_READS}: this command redirects to a file Spark can't check`;
}

function parsedReason(
  request: ApprovalRequest,
  view: ShellView,
  script: ShellScript,
): string | null {
  const commands = script.commands.filter((command) => command.words.length > 0);
  const failing = view.reads.findIndex(
    (reads, index) => !reads && !reviewPartReads(request, commands[index]!),
  );
  if (failing === -1) return redirectReason(view);
  return partReason(view, commands[failing]!, failing, view.parts.length > 1);
}

export function reviewReadRefusal(
  request: ApprovalRequest,
  view: ShellView | null,
  script: ShellScript | null,
): string | null {
  if (readTool(request)) return readToolRefusal(request);
  if (request.kind !== 'execute') return null;
  if (climbsAfterCd(script)) return READS_OUTSIDE_REASON;
  if (onlyReads(request, view)) return null;
  if (!view || view.unparsed || !script) return READS_ONLY_REASON;
  return parsedReason(request, view, script);
}

export function readReason(
  request: ApprovalRequest,
  view: ShellView | null,
  options: DecideOptions,
): string | null {
  if (onlyReads(request, view)) return ALLOWED_REASONS.safeRead;
  if (options.readsOnly !== true) {
    return routineRead(request, view, options, readTool(request))
      ? ALLOWED_REASONS.routineRead
      : null;
  }
  if (request.kind !== 'execute' && !readTool(request)) return null;
  return reviewReadRefusal(request, view, options.shell ?? null) === null
    ? ALLOWED_REASONS.safeRead
    : null;
}
