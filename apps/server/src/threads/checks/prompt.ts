import {
  REVIEW_FINDINGS_ASK,
  reviewFindingsIn,
  saysNoFindings,
  SPARK_WRITTEN_MARK,
  type CheckFinding,
  type ThreadReport,
} from '@spark-outpost/contracts';
import { REPORT_SHAPE } from '../report.ts';

export const NO_VERDICT = 'The reviewer gave no verdict';
export const UNREAD_FINDINGS = 'The reviewer reported problems Spark could not read';

const VERDICT_LINE =
  /^\s*(?:[-*+]\s*)?(?:\*\*|__)?verdict:?(?:\*\*|__)?\s*:?\s*(pass(?:es|ed)?|findings)\b/im;

export interface ReviewMaterial {
  task: string;
  report: Pick<ThreadReport, 'changed' | 'proof' | 'risks'>;
  base: string;
}

export type ReviewOutcome =
  { done: true; findings: CheckFinding[] } | { done: false; reason: string };

function findingLine(finding: CheckFinding): string {
  const place = finding.path ? ` ${finding.path}${finding.line ? `:${finding.line}` : ''}` : '';
  return `- [${finding.severity[0]!.toUpperCase()}${finding.severity.slice(1)}]${place} ${finding.text}`;
}

function reportLines(report: ReviewMaterial['report']): string {
  return [
    `Changed: ${report.changed}`,
    `Proof: ${report.proof ?? 'None stated'}`,
    `Risks: ${report.risks}`,
  ].join('\n');
}

export function checkPrompt(material: ReviewMaterial): string {
  return [
    `${SPARK_WRITTEN_MARK} Review another agent's finished work before its report goes back to the chat that asked for it. You are in a read-only copy of its work. Change nothing.`,
    `The task it was given:\n${material.task}`,
    `What it reported:\n${reportLines(material.report)}`,
    `Its changes are \`git diff ${material.base}..HEAD\` in this folder. Read them, and run read-only checks such as tests that change nothing when they help.`,
    'Judge the work against the task and its "Done when", and say whether the Proof actually shows it. Only problems that should stop this from merging are Critical or High.',
    REVIEW_FINDINGS_ASK,
    'End with a line "Verdict: pass" when nothing should stop it from merging, or "Verdict: findings".',
  ].join('\n\n');
}

export function confirmPrompt(material: ReviewMaterial, findings: readonly CheckFinding[]): string {
  return [
    `${SPARK_WRITTEN_MARK} An agent was asked to fix problems a review found. You are in a read-only copy of its work after the fix. Change nothing.`,
    `The task it was given:\n${material.task}`,
    `The problems it was asked to fix:\n${findings.map(findingLine).join('\n')}`,
    `What it reported after the fix:\n${reportLines(material.report)}`,
    `All its changes are \`git diff ${material.base}..HEAD\` in this folder.`,
    'Judge only those problems. List each one that is still not fixed, keeping its severity. Leave out one that is fixed, and one the agent explained well enough that you agree it is not a problem.',
    REVIEW_FINDINGS_ASK,
    'End with a line "Verdict: pass" when all of them are settled, or "Verdict: findings".',
  ].join('\n\n');
}

export function fixPrompt(findings: readonly CheckFinding[]): string {
  return [
    `${SPARK_WRITTEN_MARK} Another model reviewed your work and found problems that should stop it from merging:`,
    findings.map(findingLine).join('\n'),
    `Fix each one, or explain why it is not a problem. Change nothing else. This is one round: your work is checked once more after it. ${REPORT_SHAPE}`,
  ].join('\n\n');
}

export function reviewOutcome(reply: string): ReviewOutcome {
  const findings = reviewFindingsIn(reply);
  const said = VERDICT_LINE.exec(reply)?.[1]?.toLowerCase();
  const verdict = said?.startsWith('pass') ? 'pass' : said;
  if (verdict === 'findings' && findings.length === 0) {
    return { done: false, reason: UNREAD_FINDINGS };
  }
  if (verdict === 'pass' && findings.length === 0) return { done: true, findings: [] };
  if (verdict !== undefined || findings.length > 0) return { done: true, findings };
  if (saysNoFindings(reply)) return { done: true, findings: [] };
  return { done: false, reason: NO_VERDICT };
}
