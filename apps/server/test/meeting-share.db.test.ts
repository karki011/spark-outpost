import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  appendLines,
  createMeeting,
  endMeeting,
  saveWrittenNotes,
  setNotesState,
} from '../src/meetings/store.ts';
import { insertHiddenRun } from '../src/persistence/hidden-runs.ts';
import { shareSecret } from '../src/setup/secrets.ts';
import { PASSCODE, ShareHarness } from './artifact-share-support.ts';

let s: ShareHarness;

beforeEach(async () => {
  s = await ShareHarness.create();
});

afterEach(async () => {
  await s.close();
});

const path = (id: string) => `/api/meetings/${id}/share`;

async function recorded(
  title: string,
  said: string[],
  end = true,
  notes = '## Summary\n- We talked',
): Promise<string> {
  const meeting = await createMeeting(s.t.db, s.t.workspaceId, { title, goal: '' });
  await appendLines(
    s.t.db,
    s.t.workspaceId,
    meeting.id,
    said.map((text, index) => ({
      speaker: index % 2 === 0 ? 'you' : 'others',
      text,
      startMs: index * 61_000,
      endMs: index * 61_000 + 5_000,
    })),
  );
  if (end) await endMeeting(s.t.db, s.t.workspaceId, meeting.id);
  if (notes) await saveWrittenNotes(s.t.db, meeting.id, notes, null);
  return meeting.id;
}

describe('sharing a meeting', { timeout: 30_000 }, () => {
  it('uploads one escaped page of the notes, never the transcript, then stops sharing', async () => {
    const id = await recorded(
      'Launch <sync>',
      ['Only said in the room', 'Agreed & done'],
      true,
      '## Decisions\n- Ship on <b>Friday</b> & **soon**',
    );
    const client = s.client();
    expect((await client.get(path(id)).expect(200)).body).toMatchObject({
      available: true,
      share: null,
    });

    const created = await client
      .send('post', path(id), { expiresInDays: 1, passcode: true })
      .expect(201);

    expect(created.body.passcode).toMatch(PASSCODE);
    const [sent] = s.fake.posts;
    expect(sent!.title).toBe('Launch <sync>');
    expect(sent!.html).toContain('<title>Launch &lt;sync&gt;</title>');
    expect(sent!.html).toContain('<h3>Decisions</h3>');
    expect(sent!.html).toContain(
      '<li>Ship on &lt;b&gt;Friday&lt;/b&gt; &amp; <strong>soon</strong></li>',
    );
    expect(sent!.html).not.toContain('<b>Friday</b>');
    expect(sent!.html).not.toContain('Only said in the room');
    expect(sent!.html).not.toContain('Agreed');
    const share = created.body.share;
    expect(share).toMatchObject({ shareId: sent!.id, hasPasscode: true });
    expect(share.version).toBeUndefined();
    expect((await client.get(path(id)).expect(200)).body.share).toEqual(share);

    const again = await client
      .send('post', path(id), { expiresInDays: 1, passcode: false })
      .expect(409);
    expect(again.body).toEqual({
      error:
        'This meeting is already shared. Stop sharing to make a new link with different settings.',
      share,
    });

    await client.send('delete', path(id)).expect(204);
    expect(s.fake.shares.has(share.shareId)).toBe(false);
    expect(await s.secrets.get(shareSecret(share.shareId))).toBeNull();
    expect(await s.rows('meeting_shares')).toBe('[]');
  });

  it('refuses a meeting that is still recording', async () => {
    const id = await recorded('Standup', ['Morning'], false);
    const refused = await s
      .client()
      .send('post', path(id), { expiresInDays: 1, passcode: false })
      .expect(409);
    expect(refused.body.error).toBe('Stop recording first, then share the meeting.');
    expect(s.fake.posts).toHaveLength(0);
    expect(await s.rows('meeting_shares')).toBe('[]');
  });

  it('waits while notes are being written', async () => {
    const id = await recorded('Planning', ['Next quarter'], true, '');
    await setNotesState(s.t.db, id, 'writing');
    const refused = await s
      .client()
      .send('post', path(id), { expiresInDays: 1, passcode: false })
      .expect(409);
    expect(refused.body.error).toBe(
      'Notes are still being written. Share the meeting when they’re done.',
    );
    expect(s.fake.posts).toHaveLength(0);
  });

  it('refuses a meeting with no notes', async () => {
    const id = await recorded('Quiet', ['Hello'], true, '');
    const refused = await s
      .client()
      .send('post', path(id), { expiresInDays: 1, passcode: false })
      .expect(409);
    expect(refused.body.error).toBe('This meeting has no notes yet. Write notes, then share it.');
    expect(s.fake.posts).toHaveLength(0);
  });

  it('shares ordinary emails, links and long numbers', async () => {
    const id = await recorded(
      'Vendor call',
      ['Hello'],
      true,
      '- Mail sam@example.com or open https://example.com/pricing?plan=team\n- Dial 415 555 0134, meeting ID 873 2291 4410, invoice 20261215443',
    );
    await s.client().send('post', path(id), { expiresInDays: 1, passcode: false }).expect(201);
    expect(s.fake.posts[0]!.html).toContain('https://example.com/pricing?plan=team');
  });

  it('records a share and a stop in the notes run, without the link', async () => {
    const id = await recorded('Board prep', ['Numbers look fine']);
    const run = await insertHiddenRun(s.t.db, s.t.workspaceId, {
      title: 'Meeting notes',
      archived: true,
      prompt: 'notes',
      provider: 'fake',
      model: null,
      effort: null,
    });
    await s.t.db.query('INSERT INTO meeting_note_runs (run_id, meeting_id) VALUES ($1, $2)', [
      run.runId,
      id,
    ]);
    const client = s.client();
    const created = await client
      .send('post', path(id), { expiresInDays: 1, passcode: true })
      .expect(201);
    await client.send('delete', path(id)).expect(204);

    const { rows } = await s.t.db.query<{ method: string; payload: Record<string, unknown> }>(
      `SELECT method, payload FROM run_protocol_log
       WHERE run_id = $1 AND method LIKE 'spark/meeting_%' ORDER BY seq`,
      [run.runId],
    );
    const share = created.body.share;
    const payload = {
      meetingId: id,
      shareId: share.shareId,
      expiresAt: share.expiresAt,
      hasPasscode: true,
    };
    expect(rows).toEqual([
      { method: 'spark/meeting_share', payload },
      { method: 'spark/meeting_unshare', payload },
    ]);
    expect(JSON.stringify(rows)).not.toContain(share.url);
    expect(JSON.stringify(rows)).not.toContain(created.body.passcode);
  });

  it('refuses notes that hold a token', async () => {
    const id = await recorded(
      'Keys',
      ['Hello'],
      true,
      '- The key is ghp_0123456789abcdefghijABCDEFGHIJ012345',
    );
    const refused = await s
      .client()
      .send('post', path(id), { expiresInDays: 1, passcode: false })
      .expect(409);
    expect(refused.body.error).toContain('looks like a password, key or token');
    expect(s.fake.posts).toHaveLength(0);
  });

  it('takes the page down when the meeting is deleted', async () => {
    const id = await recorded('Retro', ['Went well']);
    const client = s.client();
    const created = await client
      .send('post', path(id), { expiresInDays: 1, passcode: false })
      .expect(201);
    const shareId = created.body.share.shareId as string;

    await client.send('delete', `/api/meetings/${id}`).expect(204);
    await s.sweep();

    expect(s.fake.shares.has(shareId)).toBe(false);
    expect(await s.rows('meeting_shares')).toBe('[]');
    expect(await s.secrets.get(shareSecret(shareId))).toBeNull();
  });

  it('removes the page when the meeting is deleted while it uploads', async () => {
    const id = await recorded('Offsite', ['Plans']);
    const service = s.service({
      fetch: async (input, init) => {
        if (init?.method === 'POST') await s.t.db.query('DELETE FROM meetings WHERE id = $1', [id]);
        return fetch(input, init);
      },
    });
    const refused = await s
      .client(service)
      .send('post', path(id), { expiresInDays: 1, passcode: false })
      .expect(409);

    expect(refused.body.error).toBe(
      'This meeting was deleted while it was being shared, so the link was removed.',
    );
    expect(s.fake.posts).toHaveLength(1);
    expect(s.fake.shares.size).toBe(0);
    expect(await s.rows('meeting_shares')).toBe('[]');
  });

  it('answers 404 for a meeting that does not exist', async () => {
    await s.client().get(path('00000000-0000-4000-8000-000000000000')).expect(404);
  });
});
