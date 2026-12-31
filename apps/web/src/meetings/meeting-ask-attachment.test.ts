// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MeetingLine } from '@spark-outpost/contracts';
import { meetingAttachment, newestLines } from './meeting-ask-attachment.ts';
import { createMeetingsApi } from './meetings-api.ts';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { apiFor } from '../places/place-queries.ts';
import { TRANSCRIPT_CHARS_MAX } from './meeting-ask.ts';
import { MEETING_ID, detail, lines, mockFetch } from './meetings-test-support.tsx';

const meetingsApi = apiFor(LOCAL_CONNECTION, createMeetingsApi);

const uploads: { name: string; text: string }[] = [];

vi.mock('../api/attachments.ts', () => ({
  uploadAttachment: async (file: File) => {
    uploads.push({ name: file.name, text: await file.text() });
    return { id: `file-${uploads.length}` };
  },
}));

function serve(all: MeetingLine[]) {
  return mockFetch(({ path }) => {
    if (path.includes('/lines?tail=1')) return { lines: all.slice(-200), more: false };
    const paged = /\/lines\?after=(\d+)&limit=(\d+)/.exec(path);
    if (paged) {
      const after = Number(paged[1]);
      const page = all.filter((line) => line.seq > after).slice(0, Number(paged[2]));
      return { lines: page, more: false };
    }
    return detail();
  });
}

const wordy = (from: number, to: number) =>
  lines(from, to).map((line) => ({ ...line, text: `${line.seq} ${'word '.repeat(40)}` }));

beforeEach(() => {
  uploads.length = 0;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('reading the lines a question needs', () => {
  it('reads one page when the tail is enough', async () => {
    const calls = serve(lines(1, 120));
    expect(await newestLines(meetingsApi, MEETING_ID)).toHaveLength(120);
    expect(calls).toHaveLength(1);
  });

  it('reads an empty meeting without asking again', async () => {
    const calls = serve([]);
    expect(await newestLines(meetingsApi, MEETING_ID)).toEqual([]);
    expect(calls).toHaveLength(1);
  });

  it('pages back to the first line of a meeting that fits', async () => {
    const calls = serve(lines(1, 450));
    const read = await newestLines(meetingsApi, MEETING_ID);
    expect(read.map((line) => line.seq)).toEqual(lines(1, 450).map((line) => line.seq));
    expect(calls).toHaveLength(3);
  });

  it('pages back only until the transcript limit is filled', async () => {
    const calls = serve(wordy(1, 3000));
    const read = await newestLines(meetingsApi, MEETING_ID);
    expect(read.at(-1)?.seq).toBe(3000);
    expect(read.map((line) => line.seq)).toEqual(
      Array.from({ length: read.length }, (_, index) => read[0]!.seq + index),
    );
    expect(read.length * 200).toBeGreaterThan(TRANSCRIPT_CHARS_MAX);
    expect(calls.length).toBeLessThan(4);
  });
});

describe('the attachment for a question', () => {
  it('is the whole meeting, on every question', async () => {
    serve(lines(1, 3));
    await meetingAttachment(meetingsApi, MEETING_ID);
    await meetingAttachment(meetingsApi, MEETING_ID);
    expect(uploads.map((upload) => upload.name)).toEqual(['meeting.txt', 'meeting.txt']);
    expect(uploads[1]?.text).toBe(uploads[0]?.text);
    expect(uploads[0]?.text).toContain('[0:01] You: line 1');
    expect(uploads[0]?.text).toContain('[0:03] You: line 3');
    expect(uploads[0]?.text).toContain('# Notes');
  });

  it('keeps the newest lines of a long meeting and says the earlier part is left out', async () => {
    serve(wordy(1, 3000));
    await meetingAttachment(meetingsApi, MEETING_ID);
    expect(uploads[0]?.text).toContain('Transcript (the earlier part is left out):');
    expect(uploads[0]?.text).toContain('Others: 3000 word');
    expect(uploads[0]?.text).not.toContain('You: 1 word');
  });
});
