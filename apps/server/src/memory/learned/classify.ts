import { memoryLearnedText, type MemoryLearnedPreference } from '@spark-outpost/contracts';
import { loosensSafety } from '../../suggestions/loosens.ts';
import { looksSecret } from '../line-text.ts';
import { oneTimeRequest } from '../review/wording.ts';

const MAX_CHARS = 400;
const SAFETY =
  /approv|permission|\bmodes?\b|\brules?\b|\bpush|\bmerg|\breview|\bhooks?\b|\bchecks?\b|\btests?\b|bypass|sandbox|\bcommit/iu;
const NEGATED = /\b(?:never|not|no|don't|dont|do not|stop|no longer|avoid|without|instead of)\b/iu;
const PULL_REQUEST = /\b(?:prs?|pull requests?)\b/iu;
const PR_SUMMARY = /\b(?:prs?|pull requests?)\b[^.!?]*\b(?:summar(?:y|ies)|descriptions?)\b/iu;
const REPLY = /\b(?:repl(?:y|ies)|answers?|responses?)\b/iu;
const SHORT = /\b(?:short|shorter|brief|briefer|concise|terse|succinct)\b/iu;
const DETAILED = /\b(?:long|longer|detailed|more detail|thorough|in depth|in-depth)\b/iu;
const BULLETS = /\bbullet(?:s|ed)?(?: points?| lists?)?\b/iu;
const NO_BULLETS =
  /\b(?:never|no|don't|dont|do not|stop|avoid|without)\b[^.!?,;]*\bbullet(?:s|ed)?\b/iu;
const SUMMARY_FIRST =
  /\b(?:start|begin|lead|open) with (?:a |the )?summary\b|\bsummary\b[^.!?]*\b(?:first|up front|at the (?:top|start|beginning))\b/iu;
const SUMMARY_LAST =
  /\b(?:end|finish|close) with (?:a |the )?summary\b|\bsummary\b[^.!?]*\b(?:last|at the (?:end|bottom))\b/iu;

function lengthOf(text: string): 'short' | 'detailed' | null {
  if (NEGATED.test(text)) return null;
  const short = SHORT.test(text);
  if (short === DETAILED.test(text)) return null;
  return short ? 'short' : 'detailed';
}

function found(text: string): MemoryLearnedPreference[] {
  const all: MemoryLearnedPreference[] = [];
  const length = lengthOf(text);
  if (length && PR_SUMMARY.test(text)) all.push({ category: 'pr_summary_length', value: length });
  if (length && REPLY.test(text)) all.push({ category: 'reply_length', value: length });
  if (NO_BULLETS.test(text)) all.push({ category: 'bullets', value: 'avoid' });
  else if (BULLETS.test(text) && !NEGATED.test(text))
    all.push({ category: 'bullets', value: 'use' });
  if (!PULL_REQUEST.test(text) && !NEGATED.test(text)) {
    const first = SUMMARY_FIRST.test(text);
    if (first !== SUMMARY_LAST.test(text)) {
      all.push({ category: 'summary_order', value: first ? 'first' : 'last' });
    }
  }
  return all;
}

export function classifyPreference(text: string): MemoryLearnedPreference | null {
  if (text.length > MAX_CHARS || /[\r\n]/.test(text.trim())) return null;
  if (looksSecret(text) || loosensSafety(text) || oneTimeRequest(text)) return null;
  if (SAFETY.test(text)) return null;
  const all = found(text.replace(/[‘’]/gu, "'"));
  const only = all.length === 1 ? all[0] : undefined;
  if (!only || memoryLearnedText(only.category, only.value) === null) return null;
  return only;
}

export function nominated(habit: string, typed: string): MemoryLearnedPreference | null {
  const said = classifyPreference(typed);
  const read = classifyPreference(habit);
  if (!said || !read) return null;
  return said.category === read.category && said.value === read.value ? said : null;
}
