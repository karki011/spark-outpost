import {
  ALSO_SAID,
  NONE_STATED,
  REPORT_FOOTER,
  REPORTED_BLOCKER,
  reportBlocked,
  reportStatus,
  threadResultSchema,
  SUGGESTED_THREADS,
  SUGGESTION_LINE_MAX,
  SUGGESTION_TITLE_MAX,
  THREAD_SUGGESTIONS_MAX,
  THREAD_STATUS_WORDS,
  CHECK_LABEL,
  checkedFooter,
  checkVerdictLine,
  findingText,
  type ReportCheck,
  type SuggestedThread,
  type ThreadPullRequest,
  type ThreadReport,
  type ThreadResult,
  type ThreadStatus,
  type TerminalRunStatus,
} from '@spark-outpost/contracts';
import type { StatedResult } from './stated-result.ts';

export const SUGGEST_SHAPE =
  'You can\'t start threads. When a separate piece of work should ship on its own, add a "Suggested threads:" section with one line per piece, "- Title: what it does".';

const RESULT_TOOL_SHAPE =
  'When spark_thread_result is offered, finish by calling it with the outcome (done, partial, blocked, or request_review when a person should review the work), a one-line summary and the parts below, suggested threads included; otherwise';

export const REPORT_SHAPE = `${RESULT_TOOL_SHAPE} end your reply with a "Result:" line (done, partial or blocked: blocked when something stopped you or needs the user; a check or review that found problems is done), then four labelled sections, each on its own line: "Changed:" (what you changed), "Proof:" (each check you ran with its result, measured against the task's "Done when"; inconclusive when a check could not run), "Risks:" (what could go wrong or needs a careful look) and "Blockers:" (what stopped you or needs the user). Write "None" where there is nothing to say. ${SUGGEST_SHAPE} Do not report the branch, the pull request or whether the change is committed or pushed: Spark adds its own record of them.`;

export const TURN_REASONS = {
  failed: 'Its turn failed.',
  stopped: 'Its turn was stopped.',
  gone: 'Its turn is gone.',
} as const;

const SECTION_MAX = 4000;
const SAID_MAX = 6000;
const REASON_MAX = 300;
const OPENING_LINES = 6;
const LABEL_LINE =
  /^[\s>*_#-]*(result|changed|proof|risks|blockers|suggested threads)[*_]*\s*:[*_]*\s*(.*)$/i;
const HEADING_ONLY = /^[\s>*_#-]*suggested threads[*_]*\s*$/i;
const BARE_PIECE = /^\s*(?:\*\*|__)?[A-Za-z0-9][^:.!?]{0,78}?(?:\*\*|__)?\s*(?::|\s[—–-])\s+\S/;
const BULLET = /^\s*[-*+]\s+/;
const OTHER_LABEL_LINE =
  /^\s*(?:#{1,6}\s+\S|(?:>\s*)?(?:\*\*|__)?[A-Z][A-Za-z]*(?: [A-Za-z]+){0,3}(?:\*\*|__)?\s*:(?:\*\*|__)?(?:\s|$))/;

type Section = 'result' | 'changed' | 'proof' | 'risks' | 'blockers' | 'suggested';

function sectionOf(label: string): Section {
  const lower = label.toLowerCase();
  return lower === 'suggested threads' ? 'suggested' : (lower as Section);
}

export interface ReportTurn {
  status: TerminalRunStatus | 'gone';
  reply: string;
  error: string | null;
}

export interface ReportFacts {
  status: ThreadStatus;
  branch: string | null;
  committed: boolean;
  pushed: boolean;
  pullRequest: ThreadPullRequest | null;
}

function clipped(text: string, max: number): string {
  const trimmed = text.trim();
  return trimmed.length <= max ? trimmed : `${trimmed.slice(0, max - 1).trimEnd()}…`;
}

function sectionsOf(reply: string): { found: Map<Section, string>; rest: string[] } {
  const lines = new Map<Section, string[]>();
  const rest: string[] = [];
  let current: string[] = rest;
  let inSection: Section | null = null;
  let bulletList = false;
  let newBlock = true;
  let barePieces = false;
  let barePieceRead = false;
  for (const line of reply.split('\n')) {
    const heading = HEADING_ONLY.test(line);
    const label = heading ? (['', 'suggested threads', ''] as const) : LABEL_LINE.exec(line);
    if (label) {
      const section = sectionOf(label[1]!);
      inSection = section;
      const earlier = lines.get(section) ?? [];
      if (newBlock) rest.push(...earlier);
      current = newBlock ? [] : earlier;
      lines.set(section, current);
      newBlock = false;
      current.push(label[2] ?? '');
      bulletList = (label[2] ?? '').trim() === '';
      barePieces = heading;
      barePieceRead = false;
      continue;
    }
    const bulleted = BULLET.test(line);
    const blank = line.trim() === '';
    if (barePieces && (bulleted || (!blank && BARE_PIECE.test(line)))) {
      barePieceRead = true;
      if (!bulleted) {
        current.push(`- ${line.trim()}`);
        continue;
      }
    } else if (barePieces && (!blank || barePieceRead)) {
      barePieces = false;
      current = rest;
      inSection = null;
    }
    const item = bulleted && (bulletList || inSection === 'suggested');
    if (!item && OTHER_LABEL_LINE.test(line.replace(BULLET, ''))) {
      current = rest;
      inSection = null;
    }
    if (!bulleted && line.trim() !== '') bulletList = false;
    if (line.trim() === '') newBlock = true;
    current.push(line);
  }
  const found = new Map<Section, string>();
  for (const [section, text] of lines) {
    const body = clipped(text.join('\n'), SECTION_MAX);
    if (body) found.set(section, body);
  }
  return { found, rest };
}

const ITEM = /^\s*(?:[-*+]|\d+[.)])\s+/;
const EMPHASIS = /^(?:\*\*|__)(.+?)(?:\*\*|__)\s*/;
const SPLIT = /\s*(?::|\s[—–-])\s+/;
const NONE = /^none\.?$/i;
const CLAIM = String.raw`(?:still\s+|left\s+)?(?:un|not\s+(?:yet\s+)?)?(?:committed|pushed)(?:\s+(?:yet|locally))?`;
const RECORD_CLAIM = new RegExp(
  String.raw`\s*\(\s*${CLAIM}(?:(?:\s*[,;]\s*|\s+and\s+)${CLAIM})*\s*\)`,
  'gi',
);

export function withoutRecordClaims(text: string): string {
  return text.replace(RECORD_CLAIM, '');
}

function suggestionOf(text: string): SuggestedThread | null {
  const plain = text.trim();
  if (plain === '' || NONE.test(plain)) return null;
  const bold = EMPHASIS.exec(plain);
  const head = bold ? bold[1]!.replace(/:$/, '') : null;
  const after = bold ? plain.slice(bold[0].length).replace(/^[:—–-]\s*/, '') : null;
  const split = bold ? -1 : plain.search(SPLIT);
  const title = head ?? (split > 0 ? plain.slice(0, split) : plain);
  const line = after ?? (split > 0 ? plain.slice(split).replace(SPLIT, '') : '');
  const shownTitle = clipped(title, SUGGESTION_TITLE_MAX);
  if (!shownTitle) return null;
  return { title: shownTitle, line: clipped(line.replace(/\s+/g, ' '), SUGGESTION_LINE_MAX) };
}

export function suggestedThreads(section: string): SuggestedThread[] {
  const lines = section.split('\n').filter((line) => line.trim() !== '');
  const items = lines.filter((line) => ITEM.test(line)).map((line) => line.replace(ITEM, ''));
  const first = lines[0];
  const texts = [...(first !== undefined && !ITEM.test(first) ? [first] : []), ...items];
  const found: SuggestedThread[] = [];
  for (const text of texts) {
    const suggestion = suggestionOf(text);
    if (suggestion) found.push(suggestion);
    if (found.length === THREAD_SUGGESTIONS_MAX) break;
  }
  return found;
}

function unlabelled(rest: readonly string[]): { changed: string; said: string } {
  const opening: string[] = [];
  const after: string[] = [];
  for (const line of rest) {
    if (opening.length < OPENING_LINES && line.trim() !== '') opening.push(line);
    else if (opening.length >= OPENING_LINES) after.push(line);
  }
  return {
    changed: clipped(opening.join('\n'), SECTION_MAX),
    said: clipped(after.join('\n'), SAID_MAX),
  };
}

function turnReason(turn: Pick<ReportTurn, 'status' | 'error'>): string | null {
  if (turn.status === 'succeeded') return null;
  if (turn.status === 'cancelled') return TURN_REASONS.stopped;
  if (turn.status === 'gone') return TURN_REASONS.gone;
  const error = clipped((turn.error ?? '').replace(/\s+/g, ' '), REASON_MAX);
  return error ? `Its turn failed: ${error}` : TURN_REASONS.failed;
}

export function replySuggestions(reply: string): SuggestedThread[] {
  return suggestedThreads(sectionsOf(reply).found.get('suggested') ?? '');
}

const RESULT_WORD = /^[*_\s]*(done|partial|blocked)\b[*_]*[\s,.;:—-]*/i;

function resultOf(text: string): { result: ThreadResult | null; more: string } {
  const match = RESULT_WORD.exec(text);
  if (!match) return { result: null, more: text.trim() };
  const result = threadResultSchema.parse(match[1]!.toLowerCase());
  return { result, more: text.slice(match[0].length).trim() };
}

export function replyStatesResult(reply: string): boolean {
  return resultOf(sectionsOf(reply).found.get('result') ?? '').result !== null;
}

function statusAfter(status: ThreadStatus, result: ThreadResult | null): ThreadStatus {
  return result === 'request_review' && status === 'done' ? 'ready_for_review' : status;
}

export function buildReport(
  turn: ReportTurn,
  facts: ReportFacts,
  stated: StatedResult | null = null,
): ThreadReport {
  const { found, rest } = sectionsOf(turn.reply);
  const reason = turnReason(turn);
  const { result: parsed, more } = resultOf(found.get('result') ?? '');
  const result = stated?.outcome ?? parsed;
  const labelled = [...found.keys()].some((section) => section !== 'result');
  const loose = labelled || stated ? { changed: '', said: rest.join('\n') } : unlabelled(rest);
  const changedText = stated?.changed ?? found.get('changed');
  const summaryAsChanged = stated !== null && changedText === undefined;
  const summary = stated && !summaryAsChanged ? `Summary: ${stated.summary}` : '';
  const said = clipped([summary, loose.said, more].filter(Boolean).join('\n'), SAID_MAX);
  const changed = changedText ?? (summaryAsChanged ? stated.summary : loose.changed);
  const sections = {
    result,
    changed: withoutRecordClaims(changed) || NONE_STATED,
    blockers: stated?.blockers ?? found.get('blockers') ?? NONE_STATED,
  };
  const blocked = reason === null && reportBlocked(sections);
  return {
    status: reason === null && !blocked ? statusAfter(facts.status, result) : 'needs_you',
    reason,
    ...sections,
    proof: stated?.proof ?? found.get('proof') ?? NONE_STATED,
    risks: stated?.risks ?? found.get('risks') ?? NONE_STATED,
    suggested: suggestedThreads(stated?.suggested ?? found.get('suggested') ?? ''),
    said,
    branch: facts.branch,
    committed: facts.committed,
    pushed: facts.pushed,
    pullRequest: facts.pullRequest,
  };
}

function pullWords(pull: ThreadPullRequest): string {
  const checks = pull.checks === 'none' ? '' : `, checks ${pull.checks}`;
  return `pull request #${pull.number} (${pull.state}${checks}) ${pull.url}`;
}

export function recordLine(
  report: Pick<ThreadReport, 'branch' | 'committed' | 'pushed' | 'pullRequest'>,
): string {
  return [
    report.branch ? `branch ${report.branch}` : 'no branch',
    report.committed ? 'committed' : 'not committed',
    report.pushed ? 'pushed' : 'not pushed',
    report.pullRequest ? pullWords(report.pullRequest) : 'no pull request',
  ].join(' · ');
}

export function statusWords(
  report: Pick<ThreadReport, 'status' | 'reason'>,
  blocked = false,
): string {
  const word = THREAD_STATUS_WORDS[report.status];
  const why = report.reason ?? (blocked ? REPORTED_BLOCKER : null);
  return why ? `${word} (${why})` : word;
}

export function suggestionLines(
  suggested: readonly SuggestedThread[],
  ids: readonly string[],
): string[] {
  return suggested.map((item, index) => {
    const line = item.line ? `: ${item.line}` : '';
    const id = ids[index] ? ` (suggestion ${ids[index]})` : '';
    return `- ${item.title}${line}${id}`;
  });
}

function checkLines(check: ReportCheck | undefined): string[] {
  if (!check) return [];
  const listed = [...check.open, ...check.others].map((finding) => `- ${findingText(finding)}`);
  return [`${CHECK_LABEL}: ${checkVerdictLine(check)}`, ...listed];
}

export const USER_STARTED_REPORT =
  'Started by: the user, from a suggestion; do not suggest or start it again';

export function reportText(
  report: ThreadReport,
  suggestionIds: readonly string[] = [],
  userStarted = false,
): string {
  const suggested = report.suggested ?? [];
  return [
    `Status: ${statusWords({ ...report, status: reportStatus(report) }, reportBlocked(report))}`,
    `Changed: ${report.changed}`,
    `Proof: ${report.proof || NONE_STATED}`,
    ...checkLines(report.check),
    `Branch and pull request: ${recordLine(report)}`,
    ...(userStarted ? [USER_STARTED_REPORT] : []),
    `Risks: ${report.risks}`,
    `Blockers: ${report.blockers}`,
    ...(suggested.length > 0
      ? [`${SUGGESTED_THREADS}:`, ...suggestionLines(suggested, suggestionIds)]
      : []),
    ...(report.said ? [`${ALSO_SAID}: ${report.said}`] : []),
    checkedFooter(report.check, REPORT_FOOTER),
  ].join('\n');
}
