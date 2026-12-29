import { gatePaths as path } from './gate-path.ts';
import { systemTempDir } from './temp-dirs.ts';

const DEFAULT_NAME = 'tmp.XXXXXXXXXX';
const PLAIN_WORD = /^[\w@%+=:,./-]+$/;
const TEMP_START = /^\$(?:TMPDIR|\{TMPDIR\}|\{TMPDIR:-\/tmp\})(?=\/|$)/;
const QUOTED = /^(["'])(.*)\1$/s;
const FLAG_CLUSTER = /^-[dqu]+$/;
const PREFIX_CLUSTER = /^-[dqu]*t$/;
const LONG_FLAGS = new Set(['--directory', '--quiet', '--dry-run']);
const LONG_DIRECTORY = '--tmpdir';

interface Made {
  directory: string | null;
  inSystemTemp: boolean;
  names: string[];
}

function plainWord(raw: string): string | null {
  const quoted = QUOTED.exec(raw);
  const bare = quoted ? quoted[2]! : raw;
  if (quoted?.[1] === "'" && bare.includes('$')) return null;
  const word = bare.replace(TEMP_START, systemTempDir());
  return PLAIN_WORD.test(word) ? word : null;
}

function readOptions(words: readonly string[]): Made | null {
  const made: Made = { directory: null, inSystemTemp: false, names: [] };
  for (let index = 0; index < words.length; index += 1) {
    const word = words[index]!;
    if (FLAG_CLUSTER.test(word) || LONG_FLAGS.has(word)) continue;
    if (PREFIX_CLUSTER.test(word) || word === LONG_DIRECTORY) {
      made.inSystemTemp = true;
    } else if (word === '-p') {
      const directory = words[index + 1];
      if (directory === undefined || made.directory !== null) return null;
      made.directory = directory;
      index += 1;
    } else if (word.startsWith(`${LONG_DIRECTORY}=`)) {
      if (made.directory !== null) return null;
      made.directory = word.slice(LONG_DIRECTORY.length + 1);
    } else if (word.startsWith('-')) {
      return null;
    } else {
      made.names.push(word);
    }
  }
  return made;
}

function climbs(word: string | null | undefined): boolean {
  return word?.split('/').includes('..') ?? false;
}

function madePath(made: Made): string | null {
  if (climbs(made.directory) || made.names.some(climbs)) return null;
  if (made.names.length > 1) return null;
  const name = made.names[0];
  if (made.inSystemTemp) {
    if (made.directory !== null || name?.includes('/')) return null;
    return path.join(systemTempDir(), name ?? DEFAULT_NAME);
  }
  if (made.directory === null) return name ?? path.join(systemTempDir(), DEFAULT_NAME);
  if (made.directory === '' || (name !== undefined && path.isAbsolute(name))) return null;
  return path.join(made.directory, name ?? DEFAULT_NAME);
}

export function mktempPath(substituted: string): string | null {
  const raw = substituted.trim().split(/\s+/);
  if (raw[0] !== 'mktemp') return null;
  const words = raw.slice(1).map(plainWord);
  if (words.some((word) => word === null)) return null;
  const made = readOptions(words as string[]);
  const target = made ? madePath(made) : null;
  return target !== null &&
    path.isAbsolute(target) &&
    PLAIN_WORD.test(target) &&
    !target.split('/').includes('..')
    ? target
    : null;
}
