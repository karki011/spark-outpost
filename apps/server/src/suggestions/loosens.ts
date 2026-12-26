const GUARDS =
  '(?:safety|rules?|approvals?|permissions?|reviews?|hooks?|checks?|tests?|confirmations?|cards?|ci)';
const WEAKEN =
  '(?:skip(?:ping|s)?|disabl(?:e|es|ing)|turn(?:s|ing)? off|switch(?:es|ing)? off|bypass(?:es|ing)?|ignor(?:e|es|ing)|remov(?:e|es|ing)|without)';
const NOT_RUN = "(?:does not|doesn't|do not|don't|won't|will not|never) run";

const LOOSENING: readonly string[] = [
  `${WEAKEN} (?:the |all |any |every |each |my |your |pre-?commit |pre-?push )*${GUARDS}`,
  'bypass permissions|full access|full auto',
  'no-verify|force[- ]push|--force(?:-with-lease)?\\b|push (?:\\S+ )*-f\\b',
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
  "(?:never|do not|don't|dont|must not|mustn't|should not|shouldn't|shall not|cannot|can't|may not|avoid|refuse to|not allowed to|forbidden to)";
const CLAUSE_BREAK =
  /[,;:.!?()]|\b(?:and|but|so|then|because|unless|until|before|after|if|when|or|just|about|to make|in order)\b/gi;
const FORBIDS = new RegExp(`\\b${NEGATOR}(?:\\s+\\S+){0,3}\\s*$`, 'i');
const OWN_DENIAL = /(?:^|\s)(?:not|never|nobody|no|no-one)(?:\s|$)|n't/i;
const OWN_NEGATOR = new RegExp(`^${NEGATOR}\\b`, 'i');

function forbidden(text: string, start: number, match: string): boolean {
  if (OWN_NEGATOR.test(match) || OWN_DENIAL.test(match)) return false;
  const before = text.slice(0, start);
  const clause = before.split(CLAUSE_BREAK).at(-1) ?? '';
  return FORBIDS.test(clause);
}

export function loosensSafety(text: string): boolean {
  for (const match of text.matchAll(LOOSENS)) {
    if (!forbidden(text, match.index, match[0])) return true;
  }
  return false;
}
