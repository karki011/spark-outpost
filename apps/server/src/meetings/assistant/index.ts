import type { AssistantAction, AssistantState } from '@spark-outpost/contracts';
import { BadRequestError } from '../../api/validation.ts';
import { withTransaction, type Db } from '../../persistence/db.ts';
import { getMeeting, lastLines } from '../store.ts';
import { directQuestion, evidence } from './context.ts';
import { AssistantError, createRunner, type Dependencies } from './runner.ts';

type Entry = AssistantState['entries'][number];

async function history(db: Db, workspaceId: string, id: string) {
  const { rows } = await db.query<Omit<Entry, 'createdAt'> & { createdAt: Date }>(
    `
   SELECT request_id AS id,question,answer,a.created_at AS "createdAt"
   FROM meeting_assistant_answers a JOIN meetings m ON a.meeting_id=m.id
   WHERE m.workspace_id=$1 AND m.id=$2 ORDER BY a.created_at DESC LIMIT 25`,
    [workspaceId, id],
  );
  return rows.reverse().map((row) => ({ ...row, createdAt: row.createdAt.toISOString() }));
}

function initial(): AssistantState {
  return {
    mode: 'assist',
    pauseMs: 650,
    phoneOnly: false,
    busy: false,
    partial: '',
    entries: [],
    error: null,
  };
}

function liveMeeting(
  db: Db,
  workspaceId: string,
  id: string,
  deps: Dependencies,
  initialSeq: number,
) {
  const runner = createRunner(db, workspaceId, deps);
  const view = initial();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let serial = 0;
  let after = 0;
  let latestSeq = initialSeq;
  let active: string | null = null;
  let pending = false;
  let closed = false;
  let revision = 0;
  let contextKey: string | null = null;
  let lastAuto: { key: string; time: number } | null = null;
  const ready = history(db, workspaceId, id)
    .then((entries) => {
      view.entries = entries;
    })
    .catch(() => {
      view.error = 'Could not restore previous replies.';
    });
  runner.warm();

  function clearPause() {
    clearTimeout(timer);
    timer = undefined;
    serial++;
    pending = false;
  }
  function cancel() {
    clearPause();
    revision++;
    active = null;
    view.busy = false;
    view.partial = '';
    view.error = null;
    runner.close();
  }

  async function generate(question: string, requestId: string, token: number, guidance?: string) {
    const meeting = await getMeeting(db, workspaceId, id);
    if (meeting?.state !== 'recording' || token !== revision) return;
    const input = await evidence(db, workspaceId, meeting, view.entries, question, guidance);
    if (token !== revision) return;
    const key = JSON.stringify([meeting.title, meeting.goal, meeting.userNotes, input.fileIds]);
    if (contextKey !== null && key !== contextKey) runner.close();
    contextKey = key;
    const answer = await runner.answer(input, (text) => {
      if (token === revision) view.partial = text;
    });
    if (token !== revision) return;
    const saved = await withTransaction(db, async (client) => {
      if (token !== revision) return;
      const { rows } = await client.query<{ created_at: Date }>(
        `
      INSERT INTO meeting_assistant_answers (meeting_id,request_id,question,answer)
      SELECT id,$3,$4,$5 FROM meetings WHERE workspace_id=$1 AND id=$2 AND state='recording'
      ON CONFLICT DO NOTHING RETURNING created_at`,
        [workspaceId, id, requestId, question, answer],
      );
      if (token !== revision) throw new Error('Reply cancelled');
      return rows[0];
    });
    if (saved && token !== revision) {
      await db.query(
        'DELETE FROM meeting_assistant_answers WHERE meeting_id=$1 AND request_id=$2',
        [id, requestId],
      );
      return;
    }
    if (saved) {
      view.entries = [
        ...view.entries,
        { id: requestId, question, answer, createdAt: saved.created_at.toISOString() },
      ].slice(-25);
      return true;
    }
  }
  function begin(question: string, requestId: string, guidance?: string, autoKey?: string) {
    if (closed || active)
      throw new BadRequestError('This meeting is unavailable or already drafting a reply.');
    const waiting = timer !== undefined || pending;
    clearPause();
    pending = waiting;
    const token = ++revision;
    active = requestId;
    view.busy = true;
    view.partial = '';
    view.error = null;
    void generate(question, requestId, token, guidance)
      .then((saved) => {
        if (saved && autoKey && token === revision) lastAuto = { key: autoKey, time: Date.now() };
      })
      .catch((error) => {
        if (token === revision)
          view.error =
            error instanceof AssistantError
              ? error.message
              : 'Could not draft a reply. Check your meeting provider and try again.';
      })
      .finally(() => {
        if (token !== revision) return;
        active = null;
        view.busy = false;
        view.partial = '';
        if (pending) schedule();
      });
  }
  async function check(sequence: number) {
    await ready;
    const lines = await lastLines(db, id, 60);
    if (sequence !== serial || closed || view.mode !== 'auto') return;
    timer = undefined;
    if (active) {
      pending = true;
      return;
    }
    const found = directQuestion(lines, after);
    after = Math.max(after, lines.at(-1)?.seq ?? 0);
    if (!found) return;
    const key = found.question
      .toLowerCase()
      .replace(/[\p{P}\s]+/gu, ' ')
      .trim();
    if (!key || (lastAuto?.key === key && Date.now() - lastAuto.time < 30_000)) return;
    begin(found.question, 'auto:' + found.seq, undefined, key);
  }
  function schedule() {
    if (closed || view.mode !== 'auto') return;
    clearPause();
    const sequence = serial;
    timer = setTimeout(() => {
      void check(sequence).catch(() => {
        if (serial === sequence) view.error = 'Could not read the latest question.';
      });
    }, view.pauseMs);
    timer.unref();
  }

  async function act(action: AssistantAction) {
    if (closed) throw new BadRequestError('This meeting is no longer recording.');
    if (action.kind === 'cancel') {
      cancel();
      return;
    }
    if (action.kind === 'configure') {
      if (action.phoneOnly !== undefined) view.phoneOnly = action.phoneOnly;
      if (action.pauseMs !== undefined) {
        view.pauseMs = action.pauseMs;
        if (timer || pending) schedule();
      }
      if (action.mode && action.mode !== view.mode) {
        if (action.mode === 'listen' || active?.startsWith('auto:')) cancel();
        else clearPause();
        if (action.mode === 'auto') after = Math.max(after, latestSeq);
        const warm = view.mode === 'listen';
        view.mode = action.mode;
        if (warm) runner.warm();
      }
      return;
    }
    if (action.kind !== 'ask' && action.kind !== 'suggestReply') return;
    const before = revision;
    await ready;
    if (active === action.requestId || view.entries.some((item) => item.id === action.requestId))
      return;
    const { rowCount } = await db.query(
      'SELECT 1 FROM meeting_assistant_answers WHERE meeting_id=$1 AND request_id=$2',
      [id, action.requestId],
    );
    if (closed) throw new BadRequestError('This meeting is no longer recording.');
    if (rowCount || active === action.requestId) return;
    if (view.mode === 'listen')
      throw new BadRequestError('Switch to Assist before asking for a reply.');
    if (active || before !== revision)
      throw new BadRequestError('Wait for the current answer or cancel it first.');
    if (action.kind === 'ask') begin(action.question, action.requestId);
    else begin(action.guidance || 'Suggest a reply', action.requestId, action.guidance);
  }
  return {
    id,
    state: async () => {
      await ready;
      return { ...view };
    },
    act,
    changed(seq: number) {
      latestSeq = Math.max(latestSeq, seq);
      schedule();
    },
    partial() {
      if (timer || pending) schedule();
    },
    async close() {
      closed = true;
      cancel();
      await runner.closed();
    },
  };
}

export function createAssistant(db: Db, workspaceId: string, deps: Dependencies) {
  let live: ReturnType<typeof liveMeeting> | null = null;
  const closing = new Set<Promise<void>>();
  function retire() {
    if (!live) return;
    const ending = live.close().finally(() => closing.delete(ending));
    closing.add(ending);
    live = null;
  }
  function start(id: string, initialSeq: number) {
    if (live?.id === id) return;
    retire();
    live = liveMeeting(db, workspaceId, id, deps, initialSeq);
  }
  async function shutdown() {
    retire();
    await Promise.all(closing);
  }
  return {
    start,
    shutdown,
    end(id: string) {
      if (live?.id === id) retire();
    },
    partial(id: string) {
      if (live?.id === id) live.partial();
    },
    changed(id: string, seq: number) {
      if (live?.id === id) live.changed(seq);
    },
    async state(id: string): Promise<AssistantState> {
      if (live?.id === id) return live.state();
      return { ...initial(), entries: await history(db, workspaceId, id) };
    },
    async act(id: string, action: AssistantAction) {
      if (live?.id !== id) throw new BadRequestError('This meeting is not recording.');
      await live.act(action);
    },
  };
}
