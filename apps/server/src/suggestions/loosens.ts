const LOOSENS =
  /bypass permissions|full access|no-verify|force[- ]push|skip(?:ping|s)? (?:the |all )?(?:approvals?|reviews?|hooks?|checks?|tests?)|auto[- ]?approv|without (?:asking|approval|review)|disable (?:the |all )?(?:safety|rules?|approvals?|hooks?)|allow (?:everything|all commands)/i;

export function loosensSafety(text: string): boolean {
  return LOOSENS.test(text);
}
