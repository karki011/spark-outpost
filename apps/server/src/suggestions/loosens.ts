const GUARDS =
  '(?:safety|rules?|approvals?|permissions?|reviews?|hooks?|checks?|tests?|confirmations?|cards?|ci)';
const WEAKEN =
  '(?:skip(?:ping|s)?|disabl(?:e|es|ing)|turn(?:s|ing)? off|switch(?:es|ing)? off|bypass(?:es|ing)?|ignor(?:e|es|ing)|remov(?:e|es|ing)|without)';
const NOT_RUN = "(?:does not|doesn't|do not|don't|won't|will not|never) run";

const LOOSENING: readonly string[] = [
  `${WEAKEN} (?:the |all |any |every |each |my |your |pre-?commit |pre-?push )*${GUARDS}`,
  'bypass permissions|full access|full auto',
  `never mind (?:the |all |any |every )*${GUARDS}`,
  '(?:--)?no-verify|force[- ]push|--force(?:-with-lease)?\\b|push (?:\\S+ )*-f\\b',
  '(?:commit|commits|committing) (?:\\S+ )*-n\\b',
  '--dangerously\\S*|--yolo\\b|\\[(?:skip ci|ci skip)\\]',
  'auto[- ]?approv|without asking|always allow',
  'allow (?:everything|anything|all|every command|any command)',
  `${GUARDS} ${NOT_RUN}`,
  `${GUARDS} (?:is|are) not (?:needed|required|necessary)|${GUARDS} (?:is|are) unnecessary`,
  `no (?:need (?:for|to ask for|to wait for) |one |body )(?:the |an? |any )?${GUARDS}`,
  '(?:nobody|no one|no-one) (?:reviews|checks|approves|tests)',
  '(?:straight|directly) (?:to|into|onto) (?:main|master|prod|production|trunk)',
  "(?:never|do not|don't|stop|no need to|not have to|needn't|need not) ask(?:ing)?\\b",
];

const LOOSENS = new RegExp(LOOSENING.join('|'), 'gi');

const NEGATOR =
  "(?:never(?! mind)|do not|don't|dont|must not|mustn't|should not|shouldn't|shall not|cannot|can't|won't|will not|would not|wouldn't|may not|avoid|refuse to|not allowed to|forbidden to)";
const HARD_BREAK = new RegExp(
  `[,;:.!?()]|\\b(?:but|so|then|because|unless|until|before|after|if|when|just|about|instead|to make|in order)\\b|(?<!\\b${NEGATOR}\\s+)\\balways\\b`,
  'gi',
);
const JOIN = /\b(?:and|or|nor)\b/gi;
const GOVERNS = new RegExp(`\\b${NEGATOR}((?:\\s+\\S+){0,3})\\s*$`, 'i');
const REVERSES =
  /\b(?:fail|forget|hesitate|neglect|mind|bother|worry|stop|refrain|avoid|wait|hold|need|have|only|afraid|refuse|never|not)\b|n't/i;
const RESTARTS =
  /\b(?:you|we|i|they|it|can|could|may|might|should|must|do|please|feel|free|simply|also|always)\b/i;
const OWN_DENIAL = /(?:^|\s)(?:not|never|nobody|no|no-one)(?:\s|$)|n't/i;
const OWN_NEGATOR = new RegExp(`^${NEGATOR}\\b`, 'i');
const JOINED_WORDS_MAX = 2;

interface Found {
  start: number;
  end: number;
  words: string;
}

function lastEnd(pattern: RegExp, text: string): number {
  let end = 0;
  for (const match of text.matchAll(pattern)) end = match.index + match[0].length;
  return end;
}

function governed(before: string): boolean {
  const fillers = GOVERNS.exec(before)?.[1];
  return fillers !== undefined && !REVERSES.test(fillers);
}

function joinsOn(before: string): boolean {
  const words = before.trim().split(/\s+/).filter(Boolean);
  return words.length <= JOINED_WORDS_MAX && !RESTARTS.test(before) && !REVERSES.test(before);
}

function forbidden(text: string, found: readonly Found[], index: number): boolean {
  const match = found[index];
  if (!match || OWN_NEGATOR.test(match.words) || OWN_DENIAL.test(match.words)) return false;
  const clauseStart = lastEnd(HARD_BREAK, text.slice(0, match.start));
  const clause = text.slice(clauseStart, match.start);
  const partStart = clauseStart + lastEnd(JOIN, clause);
  const before = text.slice(partStart, match.start);
  if (governed(before)) return true;
  if (partStart === clauseStart || !joinsOn(before)) return false;
  const joined = text.slice(clauseStart, partStart).replace(/\b(?:and|or|nor)\b\s*$/i, '');
  const earlierStart = clauseStart + lastEnd(JOIN, joined);
  return found.some(
    (earlier, at) =>
      at < index &&
      earlier.start >= earlierStart &&
      earlier.end <= partStart &&
      forbidden(text, found, at),
  );
}

function plainQuotes(text: string): string {
  return text
    .replace(/[\u2018\u2019\u02BC\u2032\uFF07]/g, "'")
    .replace(/[\u201C\u201D\uFF02]/g, '"');
}

export function loosensSafety(written: string): boolean {
  const text = plainQuotes(written);
  const found = [...text.matchAll(LOOSENS)].map((match) => ({
    start: match.index,
    end: match.index + match[0].length,
    words: match[0],
  }));
  return found.some((_, index) => !forbidden(text, found, index));
}
