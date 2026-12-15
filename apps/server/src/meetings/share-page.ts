import { ARTIFACT_MAX_BYTES, type Meeting } from '@spark-outpost/contracts';
import { escapeHtml, notesHtml } from './notes-html.ts';

export interface MeetingSnapshot {
  meeting: Meeting;
  notes: string;
}

const STYLE = [
  ':root{color-scheme:light dark;--bg:#fbfaf7;--text:#1f1d1a;--muted:#6b665e;--line:#e4e0d8}',
  '@media (prefers-color-scheme:dark){:root{--bg:#191816;--text:#ece8e1;--muted:#a19b91;--line:#34312c}}',
  'body{margin:0;background:var(--bg);color:var(--text);font:15px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}',
  'main{max-width:760px;margin:0 auto;padding:40px 20px 64px}',
  'h1{font-size:26px;line-height:1.25;margin:0 0 4px}',
  '.when{color:var(--muted);margin:0 0 28px;padding-bottom:16px;border-bottom:1px solid var(--line)}',
  '.notes{overflow-wrap:anywhere}',
  '.notes h2{font-size:18px;margin:28px 0 8px}',
  '.notes h3,.notes h4,.notes h5,.notes h6{font-size:16px;margin:20px 0 6px}',
  '.notes p{margin:0 0 12px}',
  '.notes ul,.notes ol{margin:0 0 12px;padding-left:22px}',
  '.notes li{margin:4px 0}',
  '.notes code{font:13px ui-monospace,SFMono-Regular,Menlo,monospace;background:var(--line);padding:1px 4px;border-radius:4px}',
].join('');

export class MeetingPageTooLarge extends Error {}

function when(meeting: Meeting): string {
  return new Date(meeting.startedAt).toLocaleString('en', {
    dateStyle: 'long',
    timeStyle: 'short',
  });
}

export function meetingShareText(snapshot: MeetingSnapshot): string {
  return [snapshot.meeting.title, snapshot.notes].join('\n');
}

export function meetingPage(snapshot: MeetingSnapshot): string {
  const { meeting, notes } = snapshot;
  const title = escapeHtml(meeting.title);
  const html = [
    '<!doctype html>',
    '<html lang="en"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${title}</title><style>${STYLE}</style></head>`,
    `<body><main><h1>${title}</h1><p class="when">${escapeHtml(when(meeting))}</p>`,
    `<div class="notes">${notesHtml(notes.trim())}</div>`,
    '</main></body></html>',
  ].join('');
  if (Buffer.byteLength(html, 'utf8') > ARTIFACT_MAX_BYTES) throw new MeetingPageTooLarge();
  return html;
}
