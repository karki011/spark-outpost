import { FINDING_SEVERITIES, findingsIn, type FindingSeverity } from './crew-triggers.ts';
import type { ReviewFindingCounts } from './github-review.ts';

export interface ReviewFinding {
  severity: FindingSeverity;
  path: string | null;
  line: number | null;
  text: string;
}

export const REVIEW_FINDINGS_ASK =
  'Start each finding on its own line with its severity in brackets, [Critical], [High], [Medium] or [Low], then path:line where it applies. Write "No findings." when there are none.';

const LOCATION =
  /^`?([\w@~+()[\]-][\w@~+()[\].-]*(?:\/[\w@~+()[\].-]+)*?)(?::(\d{1,7})(?:[-–:]\d{1,7})?)?`?(?=$|[\s:,;—–-])\s*[:,;—–-]?\s*/;

const looksLikePath = (path: string, line: string | undefined) =>
  path.includes('/') ? /\.[A-Za-z]/.test(path) : line !== undefined && /\.[A-Za-z]\w*$/.test(path);

function located(text: string): Pick<ReviewFinding, 'path' | 'line' | 'text'> {
  const match = LOCATION.exec(text);
  if (!match || !looksLikePath(match[1]!, match[2])) return { path: null, line: null, text };
  const rest = text.slice(match[0].length).trim();
  return { path: match[1]!, line: match[2] ? Number(match[2]) : null, text: rest };
}

export function reviewFindingsIn(text: string | null | undefined): ReviewFinding[] {
  return findingsIn(text ?? null).map((finding) => ({
    severity: finding.severity,
    ...located(finding.text),
  }));
}

const NO_FINDINGS = /^\s*(?:[-*+]\s*)?(?:\*\*|__)?no findings\b/im;

export function saysNoFindings(text: string | null | undefined): boolean {
  return NO_FINDINGS.test(text ?? '');
}

export function findingCounts(
  findings: readonly Pick<ReviewFinding, 'severity'>[],
): ReviewFindingCounts {
  const counts: ReviewFindingCounts = { critical: 0, high: 0, medium: 0, low: 0 };
  for (const finding of findings) counts[finding.severity] += 1;
  return counts;
}

export function markedCounts(text: string | null | undefined): ReviewFindingCounts | null {
  const findings = reviewFindingsIn(text);
  if (findings.length === 0 && !saysNoFindings(text)) return null;
  return findingCounts(findings);
}

export function findingsBySeverity(
  findings: readonly ReviewFinding[],
): { severity: FindingSeverity; findings: ReviewFinding[] }[] {
  return FINDING_SEVERITIES.map((severity) => ({
    severity,
    findings: findings.filter((finding) => finding.severity === severity),
  })).filter((group) => group.findings.length > 0);
}

export function findingPlace(finding: Pick<ReviewFinding, 'path' | 'line'>): string | null {
  if (!finding.path) return null;
  return finding.line === null ? finding.path : `${finding.path}:${finding.line}`;
}
