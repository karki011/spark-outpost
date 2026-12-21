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
  reason: z.string().nullable(),
});
export type ReportCheck = z.infer<typeof reportCheckSchema>;

export const CHECKED_FOOTER =
  "Written by the thread's agent and checked by another model. The branch and pull request line is Spark's own record.";
