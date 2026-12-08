import { sentOutParts, type RailFlag, type SentOutParts } from '@spark-outpost/contracts';

export interface FlagGroup {
  id: string;
  createdAt: string;
  flags: RailFlag[];
}

export interface SendFlagRow {
  flag: RailFlag;
  parts: SentOutParts | null;
}

function byTime(left: RailFlag, right: RailFlag): number {
  return Date.parse(left.createdAt) - Date.parse(right.createdAt);
}

export function groupSendFlags(flags: readonly RailFlag[]): FlagGroup[] {
  const sends = flags.filter((flag) => flag.rail === 'sent_out').sort(byTime);
  const first = sends[0];
  const grouped = first !== undefined && sends.length > 1;
  const alone = grouped ? flags.filter((flag) => flag.rail !== 'sent_out') : flags;
  const groups = alone.map((flag) => ({ id: flag.id, createdAt: flag.createdAt, flags: [flag] }));
  return grouped ? [...groups, { id: first.id, createdAt: first.createdAt, flags: sends }] : groups;
}

export function sendFlagRows(flags: readonly RailFlag[]): SendFlagRow[] {
  return flags.map((flag) => ({ flag, parts: sentOutParts(flag.title) }));
}

export function sharedRead(rows: readonly SendFlagRow[]): string | null {
  const reads = new Set(rows.map((row) => row.parts?.read ?? null));
  const only = reads.size === 1 ? [...reads][0] : null;
  return only ?? null;
}

function readLabels(read: string): string[] {
  return read
    .replace(/ and \d+ more$/, '')
    .split(', ')
    .filter((label) => label !== '');
}

function readSummary(rows: readonly SendFlagRow[]): string | null {
  const labels = rows.flatMap((row) => (row.parts?.read ? readLabels(row.parts.read) : []));
  if (labels.length === 0) return null;
  const web = labels.filter((label) => label.startsWith('web page')).length;
  if (web === labels.length) return 'web pages';
  return web > 0 ? 'web pages and other sensitive data' : 'sensitive data';
}

function agentOf(rows: readonly SendFlagRow[]): string {
  const agents = new Set(rows.map((row) => row.parts?.agent ?? ''));
  const only = agents.size === 1 ? [...agents][0] : '';
  return only ? only : 'Agents';
}

export function sendFlagSummary(flags: readonly RailFlag[]): string {
  const rows = sendFlagRows(flags);
  const sites = rows.every((row) => row.parts?.target.startsWith('to '));
  const sent = `${agentOf(rows)} sent data to ${flags.length} ${sites ? 'sites' : 'places'}`;
  const read = readSummary(rows);
  return read ? `${sent} after reading ${read}` : sent;
}

export function sendFlagState(flags: readonly RailFlag[]): string | null {
  const open = flags.filter((flag) => flag.status === 'open').length;
  if (open === flags.length) return null;
  return open === 0 ? 'Dismissed.' : `${flags.length - open} dismissed.`;
}
