import { treeDirs } from './command-dirs.ts';
import { commandTree } from './command-tree.ts';
import { writesSomething } from './git-control-writes.ts';
import { withoutHereData } from './here-text.ts';
import { inputTargets, nestedScripts, placedPaths, redirectTargets } from './write-targets.ts';

const BREAKS = new Set([' ', '\t', '\n', ';', '&', '|', '<', '>', '(', ')']);
const QUOTES = new Set(['"', "'", '`']);
const NOT_A_PATH = /^-|^\w+=/;
const DISCARDED = new Set(['/dev/null', '/dev/stdout', '/dev/stderr']);

function shellWords(script: string): string[] {
  const words: string[] = [];
  let word = '';
  let quote: string | null = null;
  let depth = 0;
  for (let index = 0; index < script.length; index += 1) {
    const char = script[index]!;
    if (quote === null && depth === 0 && BREAKS.has(char)) {
      if (word !== '') words.push(word);
      word = '';
      continue;
    }
    word += char;
    if (char === '\\' && quote !== "'") {
      word += script[index + 1] ?? '';
      index += 1;
    } else if (quote === "'" || quote === '`') {
      if (char === quote) quote = null;
    } else if (char === '$' && script[index + 1] === '(') {
      depth += 1;
      word += '(';
      index += 1;
    } else if (depth > 0) {
      if (char === '(') depth += 1;
      if (char === ')') depth -= 1;
    } else if (quote === '"') {
      if (char === '"') quote = null;
    } else if (QUOTES.has(char)) {
      quote = char;
    }
  }
  if (word !== '') words.push(word);
  return words;
}

function unreadWords(script: string): string[] {
  if (!writesSomething(script, [...redirectTargets(script)])) return [];
  const read = inputTargets(script);
  return shellWords(script)
    .filter((word) => !read.has(word))
    .map((word) => word.replace(/["']/g, ''))
    .filter((word) => word !== '' && !NOT_A_PATH.test(word) && !DISCARDED.has(word));
}

export function unreadWriteTargets(command: string, cwd: string, home: string): string[] {
  const texts = [command, ...nestedScripts(command)].map(withoutHereData);
  const dirs = treeDirs(commandTree(command), cwd, home).all;
  return placedPaths(texts.flatMap(unreadWords), dirs, home);
}
