import { argumentWords, commandTree } from './command-tree.ts';
import { programName } from './commands.ts';
import {
  heredocs,
  namesARunner,
  withoutDataHeredocs,
  withoutHereText,
  type Heredoc,
} from './inline-code.ts';

export const SLACKCLI = 'slackcli';

export type SlackcliUse = 'read' | 'write' | 'sign_in';

const VALUE_FLAGS: ReadonlySet<string> = new Set(['--workspace']);
const ASKS_FOR_HELP = /^(?:-h|--help|-V|--version)$/;

const READS: Readonly<Record<string, ReadonlySet<string>>> = {
  auth: new Set(['whoami', 'list']),
  conversations: new Set(['list', 'read', 'get', 'unread', 'members list']),
  search: new Set(['messages', 'channels', 'people']),
  saved: new Set(['list']),
  canvas: new Set(['list', 'read', 'comments', 'sections']),
  files: new Set(['info', 'read', 'transcript', 'download']),
  team: new Set(['info']),
  usergroups: new Set(['list', 'read']),
  emoji: new Set(['list', 'get']),
  users: new Set(['info', 'list']),
  messages: new Set(['list-drafts', 'list-scheduled']),
  update: new Set(['check']),
  logs: new Set(['show']),
};
const FED_BY_XARGS = '--words-from-xargs';
const CUT_SHORT = '--words-cut-short';
const SIGN_IN_GROUPS: ReadonlySet<string> = new Set(['auth', 'update']);

const WORKSPACE_WITH_VALUE = /^--workspace=/;

function leadingWords(args: readonly string[]): { words: string[]; rest: string[] } {
  const words: string[] = [];
  let index = 0;
  while (index < args.length) {
    const token = args[index]!;
    if (VALUE_FLAGS.has(token)) index += 2;
    else if (WORKSPACE_WITH_VALUE.test(token) || token === '--json') index += 1;
    else if (token.startsWith('-')) break;
    else {
      words.push(token);
      index += 1;
    }
  }
  return { words, rest: args.slice(index) };
}

function onlyAsksForHelp(rest: readonly string[]): boolean {
  return rest.length > 0 && rest.every((token) => ASKS_FOR_HELP.test(token));
}

export function slackcliUse(program: readonly string[]): SlackcliUse {
  const args = program.slice(1);
  const { words, rest } = leadingWords(args);
  const [group = '', verb = '', third = ''] = words.map((word) => word.toLowerCase());
  if (args.includes(FED_BY_XARGS) || args.includes(CUT_SHORT)) {
    return group === '' || SIGN_IN_GROUPS.has(group) ? 'sign_in' : 'write';
  }
  if (group === '') return rest.length === 0 || onlyAsksForHelp(rest) ? 'read' : 'write';
  const reads = READS[group];
  if (reads?.has(`${verb} ${third}`) || reads?.has(verb)) return 'read';
  if (verb === '' && onlyAsksForHelp(rest)) return 'read';
  return SIGN_IN_GROUPS.has(group) ? 'sign_in' : 'write';
}

const WORD = `'[^']*'|"[^"$\`\\\\]*"|[^\\s;|&()\`$"'<>]+`;
const IN_TEXT = new RegExp(
  `(?:^|[^\\w.-])slackcli(?:\\.exe)?((?:[ \\t]+(?:${WORD}))*)([ \\t]*["'$\`])?`,
  'g',
);
const WORDS = new RegExp(WORD, 'g');

function unquoted(word: string): string {
  return /^(['"]).*\1$/s.test(word) ? word.slice(1, -1) : word;
}

function opaqueCommands(command: string): string[][] {
  return [...command.matchAll(IN_TEXT)].map((found) => [
    SLACKCLI,
    ...(found[1]!.match(WORDS) ?? []).map(unquoted),
    ...(found[2] ? [CUT_SHORT] : []),
  ]);
}

const EASY_TO_BALANCE = /^[\w\s./:=,@%+|;&()$-]*$/;
const CASE_ARM = /\b(?:case|esac)\b/;

function closing(text: string, from: number): number {
  let depth = 1;
  for (let at = from; at < text.length; at += 1) {
    if (text[at] === '(') depth += 1;
    else if (text[at] === ')' && (depth -= 1) === 0) return at;
  }
  return -1;
}

function balanced(inside: string, paren: boolean): boolean {
  if (!paren) return !inside.includes('\\');
  return EASY_TO_BALANCE.test(inside) && !CASE_ARM.test(inside);
}

interface Substitutions {
  found: string[];
  openAt: number | null;
}

function substitutionsIn(text: string): Substitutions {
  const found: string[] = [];
  let at = 0;
  while (at < text.length) {
    const dollar = text.indexOf('$(', at);
    const tick = text.indexOf('`', at);
    if (dollar === -1 && tick === -1) break;
    const paren = tick === -1 || (dollar !== -1 && dollar < tick);
    const start = paren ? dollar + 2 : tick + 1;
    const end = paren ? closing(text, start) : text.indexOf('`', start);
    if (end === -1 || !balanced(text.slice(start, end), paren)) {
      found.push(text.slice(start));
      return { found, openAt: paren ? dollar : tick };
    }
    found.push(text.slice(start, end));
    at = end + 1;
  }
  return { found, openAt: null };
}

const ONLY_READS_ITS_INPUT = /^(?:cat|tee|git|gh)\b/;
const TAKES_TEXT = /^(?:git|gh)\b/;
const SHELL_READS_IT = /(?:^|[\s;&|(])(?:sh|bash|zsh|dash|ksh|fish)\b/;

function lastCommand(text: string): string {
  return text
    .split(/[|;&\n]/)
    .at(-1)!
    .trim()
    .replace(/^\(+\s*/, '');
}

const QUOTED = /'[^']*'|"(?:[^"\\]|\\.)*"/g;
const ONE_PLAIN_READER = /^\s*(?:cat|tee)\b[^'"\\$`|;&()]*$/;

function withoutQuoted(text: string): string | null {
  const bare = text.replace(QUOTED, ' ');
  return /['"\\]/.test(bare) ? null : bare;
}

function plainlyData(heredoc: Heredoc): boolean {
  if (heredoc.after.includes('|')) return false;
  const prefix = withoutHereText(heredoc.prefix);
  const { openAt } = substitutionsIn(prefix);
  if (openAt === null) {
    const bare = withoutQuoted(prefix);
    return bare !== null && ONLY_READS_ITS_INPUT.test(lastCommand(bare));
  }
  if (prefix[openAt] !== '$') return false;
  const outer = withoutQuoted(prefix.slice(0, openAt).replace(/"$/, ''));
  return (
    outer !== null &&
    TAKES_TEXT.test(lastCommand(outer)) &&
    ONE_PLAIN_READER.test(prefix.slice(openAt + 2))
  );
}

function parsedAsShell(heredoc: Heredoc, runnerNamed: boolean): boolean {
  if (heredoc.runs) return SHELL_READS_IT.test(heredoc.before.split(/[|;&]/).at(-1)!);
  return !runnerNamed && plainlyData(heredoc);
}

function runInHeredocs(command: string): string[][] {
  const runnerNamed = namesARunner(command);
  return heredocs(command).flatMap((heredoc) => {
    if (!parsedAsShell(heredoc, runnerNamed)) return opaqueCommands(heredoc.body);
    return heredoc.quoted ? [] : substitutionsIn(heredoc.body).found.flatMap(opaqueCommands);
  });
}

export function isSlackcli(program: readonly string[]): boolean {
  return (
    programName(program)
      .toLowerCase()
      .replace(/\.exe$/, '') === SLACKCLI
  );
}

export function slackcliCommands(command: string): string[][] {
  const text = withoutDataHeredocs(command);
  const tree = commandTree(text);
  const direct = tree.commands
    .filter(isSlackcli)
    .map((program) =>
      tree.fedByXargs.includes(program)
        ? [...argumentWords(tree, program), FED_BY_XARGS]
        : argumentWords(tree, program),
    );
  const inText = tree.opaque ? opaqueCommands(text) : [];
  const found = [...direct, ...inText, ...runInHeredocs(command)];
  return [...new Map(found.map((program) => [JSON.stringify(program), program])).values()];
}

export function slackcliUses(command: string): SlackcliUse[] {
  return slackcliCommands(command).map(slackcliUse);
}
