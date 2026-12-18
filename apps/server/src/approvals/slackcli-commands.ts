import { argumentWords, commandTree } from './command-tree.ts';
import { programName } from './commands.ts';
import { withoutDataHeredocs } from './inline-code.ts';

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
  if (args.includes(FED_BY_XARGS)) {
    return group === '' || SIGN_IN_GROUPS.has(group) ? 'sign_in' : 'write';
  }
  if (group === '') return rest.length === 0 || onlyAsksForHelp(rest) ? 'read' : 'write';
  const reads = READS[group];
  if (reads?.has(`${verb} ${third}`) || reads?.has(verb)) return 'read';
  if (verb === '' && onlyAsksForHelp(rest)) return 'read';
  return SIGN_IN_GROUPS.has(group) ? 'sign_in' : 'write';
}

const IN_TEXT = /(?:^|[^\w.-])slackcli(?:\.exe)?((?:[ \t]+[^\s;|&()`$"'<>]+)*)/g;

function opaqueCommands(command: string): string[][] {
  return [...command.matchAll(IN_TEXT)].map((found) => [
    SLACKCLI,
    ...found[1]!.trim().split(/\s+/).filter(Boolean),
  ]);
}

function isSlackcli(program: readonly string[]): boolean {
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
  const found = tree.opaque ? [...direct, ...opaqueCommands(text)] : direct;
  return [...new Map(found.map((program) => [JSON.stringify(program), program])).values()];
}

export function slackcliUses(command: string): SlackcliUse[] {
  return slackcliCommands(command).map(slackcliUse);
}
