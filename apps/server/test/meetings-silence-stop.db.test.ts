import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Meeting, NewMeetingLine } from '@spark-outpost/contracts';
import { createMeetingService } from '../src/meetings/service.ts';
import type { MeetingSource } from '../src/meetings/source.ts';
import { getMeeting } from '../src/meetings/store.ts';
import { createTestDb, type TestDb } from './support.ts';

let t: TestDb;

beforeEach(async () => {
  t = await createTestDb();
});

afterEach(async () => {
  await t.cleanup();
});

const QUIET_MS = 300;

type ReadMeeting = (id: string) => Promise<Meeting | null>;

function setup({
  loseOnStart = false,
  stopFails = false,
  readMeeting,
}: { loseOnStart?: boolean; stopFails?: boolean; readMeeting?: ReadMeeting } = {}) {
  const stopped: string[] = [];
  let deliver: (lines: NewMeetingLine[]) => Promise<void> = async () => undefined;
  const source: MeetingSource = {
    state: () => ({ available: true, reason: null }),
    start: async (_id, give, lost) => {
      deliver = give;
      if (loseOnStart) lost();
    },
    stop: async (id) => {
      stopped.push(id);
      if (stopFails) throw new Error('capture did not stop');
    },
  };
  const meetings = createMeetingService({
    db: t.db,
    workspaceId: t.workspaceId,
    source,
    publish: () => undefined,
    silenceStopMs: QUIET_MS,
    ...(readMeeting ? { readMeeting } : {}),
  });
  const say = (text: string) => deliver([{ speaker: 'you', text, startMs: 0, endMs: 500 }]);
  return { meetings, stopped, say };
}

function heldRead() {
  const waiting: (() => void)[] = [];
  const read: ReadMeeting = async (id) => {
    await new Promise<void>((resolve) => waiting.push(resolve));
    return getMeeting(t.db, t.workspaceId, id);
  };
  const releaseAll = () => waiting.splice(0).forEach((resolve) => resolve());
  return { read, waiting, releaseAll };
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function stateOf(id: string) {
  return (await getMeeting(t.db, t.workspaceId, id))?.state;
}

async function settled(id: string) {
  for (let tries = 0; tries < 50 && (await stateOf(id)) === 'recording'; tries += 1) {
    await pause(50);
  }
  return stateOf(id);
}

describe('a recording with no transcript', () => {
  it('stops by itself once no line has arrived for the silence limit', async () => {
    const { meetings, stopped } = setup();
    const meeting = await meetings.start({ title: 'Quiet room' });
    expect(await stateOf(meeting.id)).toBe('recording');
    expect(await settled(meeting.id)).toBe('ended');
    expect(stopped).toEqual([meeting.id]);
  });

  it('waits the full limit again after each stored line', async () => {
    const { meetings, stopped, say } = setup();
    const meeting = await meetings.start({ title: 'Talking' });
    await pause(QUIET_MS / 2);
    await say('Still here.');
    await pause(QUIET_MS / 2 + 50);
    await say('And still talking.');
    await pause(QUIET_MS / 2 + 50);
    expect(await stateOf(meeting.id)).toBe('recording');
    expect(stopped).toEqual([]);
    expect(await settled(meeting.id)).toBe('ended');
  });

  it('leaves a meeting the user stopped alone', async () => {
    const { meetings, stopped, say } = setup();
    const meeting = await meetings.start({ title: 'Short call' });
    await meetings.stop(meeting.id);
    await say('A last line stored after Stop.');
    await pause(QUIET_MS * 2);
    expect(stopped).toEqual([meeting.id]);
    expect(await stateOf(meeting.id)).toBe('ended');
  });

  it('arms no stop for a meeting whose capture was lost while starting', async () => {
    const { meetings, stopped } = setup({ loseOnStart: true });
    const meeting = await meetings.start({ title: 'Lost at once' });
    expect(await settled(meeting.id)).toBe('interrupted');
    await pause(QUIET_MS * 2);
    expect(stopped).toEqual([]);
  });

  it('still ends the meeting, once, when stopping capture fails', async () => {
    const { meetings, stopped } = setup({ stopFails: true });
    const meeting = await meetings.start({ title: 'Stuck capture' });
    expect(await settled(meeting.id)).toBe('ended');
    await pause(QUIET_MS * 3);
    expect(stopped).toEqual([meeting.id]);
  });

  it('checks again after a failed status read', async () => {
    let failed = 0;
    const { meetings, stopped } = setup({
      readMeeting: async (id) => {
        failed += 1;
        if (failed === 1) throw new Error('database away');
        return getMeeting(t.db, t.workspaceId, id);
      },
    });
    const meeting = await meetings.start({ title: 'Flaky read' });
    expect(await settled(meeting.id)).toBe('ended');
    expect(failed).toBe(2);
    expect(stopped).toEqual([meeting.id]);
  });

  it('keeps recording when a line arrives while a check is reading', async () => {
    const held = heldRead();
    const { meetings, stopped, say } = setup({ readMeeting: held.read });
    const meeting = await meetings.start({ title: 'Late line' });
    await pause(QUIET_MS + 50);
    expect(held.waiting).toHaveLength(1);
    await say('Spoken just in time.');
    held.releaseAll();
    await pause(50);
    expect(await stateOf(meeting.id)).toBe('recording');
    expect(stopped).toEqual([]);
    await meetings.stop(meeting.id);
    held.releaseAll();
  });

  it('starts no new check when the user stops during a pending read', async () => {
    let reads = 0;
    const held = heldRead();
    const { meetings, stopped } = setup({
      readMeeting: async (id) => {
        reads += 1;
        if (reads === 1) throw await held.read(id).then(() => new Error('read failed'));
        return getMeeting(t.db, t.workspaceId, id);
      },
    });
    const meeting = await meetings.start({ title: 'Stopped mid-check' });
    await pause(QUIET_MS + 50);
    expect(held.waiting).toHaveLength(1);
    await meetings.stop(meeting.id);
    held.releaseAll();
    await pause(QUIET_MS * 2);
    expect(reads).toBe(1);
    expect(stopped).toEqual([meeting.id]);
  });
});
