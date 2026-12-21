import { z } from 'zod';
import { FINDING_SEVERITIES } from './crew-triggers.ts';

export const checkReviewerSchema = z.object({
  provider: z.string(),
  model: z.string(),
  label: z.string(),
});
export type CheckReviewer = z.infer<typeof checkReviewerSchema>;

export const checkFindingSchema = z.object({
  severity: z.enum(FINDING_SEVERITIES),
  path: z.string().nullable(),
  line: z.number().int().nullable(),
  text: z.string(),
});
export type CheckFinding = z.infer<typeof checkFindingSchema>;

export const checkVerdictSchema = z.enum(['passed', 'fixed', 'open', 'not_checked']);
export type CheckVerdict = z.infer<typeof checkVerdictSchema>;

export const reportCheckSchema = z.object({
  verdict: checkVerdictSchema,
  reviewer: checkReviewerSchema.nullable(),
  found: z.number().int().nonnegative(),
  open: z.array(checkFindingSchema),
  others: z.array(checkFindingSchema).default([]),
  reason: z.string().nullable(),
});
export type ReportCheck = z.infer<typeof reportCheckSchema>;

export const CHECKED_FOOTER =
  "Written by the thread's agent and checked by another model. The branch and pull request line is Spark's own record.";

export const CHECK_LABEL = 'Check';

function problems(count: number): string {
  return count === 1 ? '1 problem' : `${count} problems`;
}

export function checkVerdictLine(check: ReportCheck): string {
  if (check.verdict === 'not_checked') {
    return check.reason ? `Not checked · ${check.reason}` : 'Not checked';
  }
  const by = `Checked by ${check.reviewer?.label ?? 'another model'}`;
  if (check.verdict === 'passed') return `${by} · no blocking problems`;
  if (check.verdict === 'fixed') return `${by} · ${problems(check.found)} fixed in one round`;
  const open = `${by} · ${problems(check.open.length)} still open`;
  return check.reason ? `${open} · ${check.reason}` : open;
}

export function findingText(finding: CheckFinding): string {
  const severity = `${finding.severity[0]!.toUpperCase()}${finding.severity.slice(1)}`;
  const place = finding.path ? ` ${finding.path}${finding.line ? `:${finding.line}` : ''}` : '';
  return `[${severity}]${place} ${finding.text}`;
}

export function checkedFooter(check: ReportCheck | undefined, unchecked: string): string {
  if (!check || check.verdict === 'not_checked') return unchecked;
  return CHECKED_FOOTER.replace('another model', check.reviewer?.label ?? 'another model');
}
