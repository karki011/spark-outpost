import {
  CHAT_MESSAGE_MAX,
  checkVerdictLine,
  findingText,
  stackOrder,
  type ReportCheck,
  type ThreadReport,
  type ThreadStatus,
} from '@spark-outpost/contracts';
import { recordLine, statusWords } from './report.ts';

export interface WrapUpPiece {
  id: string;
  title: string;
  position: number;
  status: ThreadStatus;
  reason: string | null;
  record: Pick<ThreadReport, 'branch' | 'committed' | 'pushed' | 'pullRequest'> | null;
  stackedOn: string | null;
  proof?: string | null;
  check?: ReportCheck | undefined;
}

export const WRAP_UP_FROM = 'Spark';

const OPENING =
  'Every thread of this chat has ended or cannot start by itself. Spark wrote this message; the user did not write it.';
const RECORD =
  "What each line says about branches, commits, pushes and pull requests is Spark's own record as it is now: report it as it stands, whatever a thread's report said about committing or pushing.";
const ASK =
  'Reply with a wrap-up for the user: what was done, what failed or was stopped, which threads need them, which pull requests are open and the order to merge them. Give a table with one row per thread: its done check, the proof its line here reports and its status; say so where it reports none. This is a report and asks for no new work.';

function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

const PROOF_MAX = 600;
const BODY_MAX = CHAT_MESSAGE_MAX - 200;
const SEPARATOR = ' · ';
const DETAIL_MIN = 40;
const FINDINGS_MIN = 40;
const MERGE_MAX = 4_000;
const NOT_LISTED_MAX = 80;
const PROOF_BUDGET = 6_000;

function proofRoom(pieces: number): number {
  return Math.min(PROOF_MAX, Math.floor(PROOF_BUDGET / Math.max(pieces, 1)));
}

function clipped(words: string, room: number): string {
  return words.length <= room ? words : `${words.slice(0, room - 1)}…`;
}

function proofWords(proof: string | null, room: number): string {
  const words = oneLine(proof ?? '');
  return words === '' ? 'none' : clipped(words, room);
}

function quoted(title: string): string {
  return `“${oneLine(title)}”`;
}

const OPEN_SHOWN = 3;

function checkSummary(check: ReportCheck): string {
  const more = check.open.length - Math.min(check.open.length, OPEN_SHOWN);
  const verdict = `check: ${oneLine(checkVerdictLine(check))}`;
  return more > 0 ? `${verdict} · ${more} more open` : verdict;
}

function openFindings(check: ReportCheck, room: number): string[] {
  const shown = check.open.slice(0, OPEN_SHOWN);
  if (shown.length === 0) return [];
  return [
    clipped(shown.map((finding) => `open: ${oneLine(findingText(finding))}`).join(' · '), room),
  ];
}

function headOf(piece: WrapUpPiece, titles: ReadonlyMap<string, string>, room: number): string {
  const reason = piece.reason === null ? null : oneLine(piece.reason);
  const stackedOn = piece.stackedOn === null ? undefined : titles.get(piece.stackedOn);
  return [
    `${quoted(piece.title)}: ${statusWords({ status: piece.status, reason })}`,
    ...(piece.record ? [recordLine(piece.record)] : []),
    ...(stackedOn === undefined ? [] : [`stacked on ${quoted(stackedOn)}`]),
    ...(piece.proof === undefined ? [] : [`proof reported: ${proofWords(piece.proof, room)}`]),
  ].join(SEPARATOR);
}

function summaryCost(piece: WrapUpPiece): number {
  return piece.check ? checkSummary(piece.check).length + SEPARATOR.length : 0;
}

function pieceLine(piece: WrapUpPiece, head: string, detail: number, room: number): string {
  if (!piece.check) return clipped(head, detail);
  const findings = openFindings(piece.check, room);
  const findingsRoom = findings.length > 0 ? Math.floor(detail / 2) : 0;
  const shownFindings =
    findingsRoom > FINDINGS_MIN
      ? [clipped(findings.join(''), findingsRoom - SEPARATOR.length)]
      : [];
  const headRoom = detail - (shownFindings.length > 0 ? findingsRoom : 0);
  return [clipped(head, headRoom), checkSummary(piece.check), ...shownFindings].join(SEPARATOR);
}

function inOrder(pieces: readonly WrapUpPiece[]): WrapUpPiece[] {
  const byId = new Map(pieces.map((piece) => [piece.id, piece]));
  return stackOrder(
    pieces.map((piece) => ({
      conversationId: piece.id,
      dependsOn: piece.stackedOn !== null && byId.has(piece.stackedOn) ? piece.stackedOn : null,
      position: piece.position,
    })),
  ).flatMap((item) => byId.get(item.conversationId) ?? []);
}

export function mergeOrder(pieces: readonly WrapUpPiece[]): string[] {
  const ids = new Set(pieces.map((piece) => piece.id));
  const bases = new Set(pieces.flatMap((piece) => piece.stackedOn ?? []));
  return inOrder(pieces)
    .filter(
      (piece) => (piece.stackedOn !== null && ids.has(piece.stackedOn)) || bases.has(piece.id),
    )
    .map((piece) => piece.title);
}

function mergeLine(pieces: readonly WrapUpPiece[]): string[] {
  const order = mergeOrder(pieces);
  if (order.length < 2) return [];
  const names = clipped(order.map(quoted).join(', then '), MERGE_MAX);
  return [`Merge the stacked pull requests in this order: ${names}.`];
}

function listed(ordered: readonly WrapUpPiece[], room: number): number {
  let used = 0;
  for (const [index, piece] of ordered.entries()) {
    used += summaryCost(piece) + DETAIL_MIN + 1;
    if (used > room) return index;
  }
  return ordered.length;
}

function notListedLine(count: number): string[] {
  return count > 0 ? [`${count} more threads are not listed here; see the Threads tab.`] : [];
}

export function wrapUpBody(pieces: readonly WrapUpPiece[]): string {
  const titles = new Map(pieces.map((piece) => [piece.id, piece.title]));
  const room = proofRoom(pieces.length);
  const merge = mergeLine(pieces);
  const ordered = inOrder(pieces);
  const fixed = [OPENING, ...merge, RECORD, ASK].join('\n').length;
  const free = BODY_MAX - fixed - NOT_LISTED_MAX;
  const shown = ordered.slice(0, listed(ordered, free));
  const reserved = shown.reduce((sum, piece) => sum + summaryCost(piece) + 1, 0);
  const detail = Math.floor((free - reserved) / Math.max(shown.length, 1));
  return [
    OPENING,
    ...shown.map((piece) => pieceLine(piece, headOf(piece, titles, room), detail, room)),
    ...notListedLine(ordered.length - shown.length),
    ...merge,
    RECORD,
    ASK,
  ].join('\n');
}
