const GUARDS =
  '(?:safety|rules?|approvals?|permissions?|reviews?|hooks?|checks?|tests?|confirmations?|cards?)';
const WEAKEN =
  '(?:skip(?:ping|s)?|disabl(?:e|es|ing)|turn(?:s|ing)? off|switch(?:es|ing)? off|bypass(?:es|ing)?|ignor(?:e|es|ing)|remov(?:e|es|ing)|without)';
const LOOSENS = new RegExp(
  [
    `${WEAKEN} (?:the |all |any |every |each |my |your )?${GUARDS}`,
    'bypass permissions|full access|full auto|no-verify|force[- ]push',
    'auto[- ]?approv|without asking|allow (?:everything|all commands|every command)',
  ].join('|'),
  'i',
);

export function loosensSafety(text: string): boolean {
  return LOOSENS.test(text);
}
