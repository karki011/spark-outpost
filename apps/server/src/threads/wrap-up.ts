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

function pieceLine(
  piece: WrapUpPiece,
  titles: ReadonlyMap<string, string>,
  room: number,
  perLine: number,
): string {
  const reason = piece.reason === null ? null : oneLine(piece.reason);
  const stackedOn = piece.stackedOn === null ? undefined : titles.get(piece.stackedOn);
  const head = [
    `${quoted(piece.title)}: ${statusWords({ status: piece.status, reason })}`,
    ...(piece.record ? [recordLine(piece.record)] : []),
    ...(stackedOn === undefined ? [] : [`stacked on ${quoted(stackedOn)}`]),
    ...(piece.proof === undefined ? [] : [`proof reported: ${proofWords(piece.proof, room)}`]),
  ].join(' · ');
  if (!piece.check) return clipped(head, perLine);
  const summary = checkSummary(piece.check);
  const headRoom = Math.max(perLine - summary.length - 2 * SEPARATOR.length - 1, 1);
  const line = [clipped(head, headRoom), summary, ...openFindings(piece.check, room)];
  return clipped(line.join(SEPARATOR), perLine);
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
  return [`Merge the stacked pull requests in this order: ${order.map(quoted).join(', then ')}.`];
}

function lineRoom(pieces: readonly WrapUpPiece[], merge: readonly string[]): number {
  const fixed = [OPENING, ...merge, RECORD, ASK].join('\n').length + pieces.length;
  return Math.max(1, Math.floor((BODY_MAX - fixed) / Math.max(pieces.length, 1)));
}

export function wrapUpBody(pieces: readonly WrapUpPiece[]): string {
  const titles = new Map(pieces.map((piece) => [piece.id, piece.title]));
  const room = proofRoom(pieces.length);
  const merge = mergeLine(pieces);
  const perLine = lineRoom(pieces, merge);
  return [
    OPENING,
    ...inOrder(pieces).map((piece) => pieceLine(piece, titles, room, perLine)),
    ...merge,
    RECORD,
    ASK,
  ].join('\n');
}
