import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SHARE_TIMEOUT_MS } from '../src/artifacts/share-service.ts';
import { createShare } from '../src/artifacts/shares.ts';
import { findVersion, listArtifactPages } from '../src/artifacts/store.ts';
import { memorySecretStore } from '../src/setup/secrets.ts';
import { PASSCODE, startFakeWorker, type FakeWorker } from './artifact-share-support.ts';
import { ArtifactHarness } from './artifact-support.ts';
import { answerCard, cardResult } from './spark-mcp-support.ts';
import { createTestDb, type TestDb } from './support.ts';

let t: TestDb;
let h: ArtifactHarness;
let worker: FakeWorker;

beforeEach(async () => {
  t = await createTestDb();
  h = await ArtifactHarness.create(t);
  worker = await startFakeWorker();
});

afterEach(async () => {
  await h.close();
  await worker.close();
  await t.cleanup();
});

const PAGE = '<!doctype html><h1>Costs</h1>';
const ASKED = 'Make me a cost dashboard, then share it and send me the link';

async function shownPage(kind = 'html', content = PAGE): Promise<string> {
  const shown = await h.call({ action: 'publish', title: 'Costs', kind, content });
  if (shown.facts.outcome === 'waiting_for_user') {
    const card = await answerCard(t, 'confirm');
    await cardResult(t, card.id);
    const [page] = await listArtifactPages(t.db, h.chat.conversationId);
    return page!.id;
  }
  return shown.facts.id as string;
}

function auditedShares(): string {
  const entries = (h.recorded.audited as { method?: string }[]).filter(
    (entry) => entry.method === 'spark/share_artifact',
  );
  return JSON.stringify(entries);
}

async function storedShareAudit(): Promise<string> {
  for (let tries = 0; tries < 80; tries++) {
    const { rows } = await t.db.query<{ payload: unknown }>(
      `SELECT payload FROM run_protocol_log WHERE method = 'spark/share_artifact'`,
    );
    const text = JSON.stringify(rows.map((row) => row.payload));
    if (text.includes('"outcome":"done"')) return text;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  return '';
}

describe('spark_artifact share', { timeout: 30_000 }, () => {
  it('shares at once in Manual when the user asked, and returns the link and passcode', async () => {
    await h.start('default', ASKED, { shareOrigin: worker.origin });
    const id = await shownPage();

    const shared = await h.call({ action: 'share', id, passcode: true });

    expect(shared.facts).toMatchObject({ outcome: 'done' });
    const [sent] = worker.fake.posts;
    expect(sent).toMatchObject({ title: 'Costs', html: PAGE, expiresInDays: 1 });
    expect(shared.facts.link).toBe(`${worker.origin}/a/${sent!.id}`);
    const code = String(shared.facts.passcode);
    expect(code).toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    expect(code.replace('-', '')).toMatch(PASSCODE);
    expect(auditedShares()).not.toContain(sent!.id);
    expect(auditedShares()).not.toContain(code);
    const stored = await storedShareAudit();
    expect(stored).toContain('"outcome":"done"');
    expect(stored).not.toContain(sent!.id);
    expect(stored).not.toContain(code);
    expect(stored).not.toContain(code.replace('-', ''));
  });

  it('asks with a card in Bypass permissions when the user did not ask to share', async () => {
    await h.start('bypassPermissions', 'Make me a dashboard', { shareOrigin: worker.origin });
    const id = await shownPage();

    const shared = await h.call({ action: 'share', id });

    expect(shared.facts).toMatchObject({ outcome: 'waiting_for_user' });
    expect(worker.fake.posts).toEqual([]);

    const card = await answerCard(t, 'confirm');
    const settled = await cardResult(t, card.id);

    expect(settled.payload.sparkResult).toMatchObject({
      state: 'done',
      url: `${worker.origin}/a/${worker.fake.posts[0]!.id}`,
    });
  });

  it('asks with a card when the asking message came from another chat', async () => {
    await h.start('auto', ASKED, { shareOrigin: worker.origin });
    await t.db.query(`UPDATE runs SET source = 'chat' WHERE id = $1`, [h.chat.runId]);
    const id = await shownPage();

    const shared = await h.call({ action: 'share', id });

    expect(shared.facts).toMatchObject({ outcome: 'waiting_for_user' });
    expect(worker.fake.posts).toEqual([]);
  });

  it('asks with a card in a custom agent’s chat even when the user asked to share', async () => {
    await h.start('bypassPermissions', ASKED, { shareOrigin: worker.origin });
    const id = await shownPage();
    await t.db.query(`UPDATE runs SET provider = 'acp' WHERE id = $1`, [h.chat.runId]);

    const shared = await h.call({ action: 'share', id });

    expect(shared.facts).toMatchObject({ outcome: 'waiting_for_user' });
    expect(worker.fake.posts).toEqual([]);
  });

  it('returns the existing link, and refuses when a passcode was asked for an open link', async () => {
    await h.start('default', ASKED, { shareOrigin: worker.origin });
    const id = await shownPage();
    const first = await h.call({ action: 'share', id });

    const again = await h.call({ action: 'share', id });
    const withCode = await h.call({ action: 'share', id, passcode: true });

    expect(again.facts).toMatchObject({
      outcome: 'done',
      link: first.facts.link,
      passcode: null,
      hasPasscode: false,
    });
    expect(withCode.result.isError).toBe(true);
    expect(withCode.text).toContain('no passcode protects it');
    expect(worker.fake.posts).toHaveLength(1);
  });

  it('fails a confirmed passcode share when the version was shared openly while the card waited', async () => {
    const secrets = memorySecretStore();
    await h.start('default', 'Make me a dashboard', { shareOrigin: worker.origin, secrets });
    const id = await shownPage();
    const waiting = await h.call({ action: 'share', id, passcode: true });
    expect(waiting.facts).toMatchObject({ outcome: 'waiting_for_user' });
    const stored = await findVersion(t.db, id, 1);
    await createShare(
      {
        db: t.db,
        secrets,
        service: { origin: worker.origin, fetch, timeoutMs: SHARE_TIMEOUT_MS },
        origin: worker.origin,
        uploadKey: null,
        chatFolders: h.base,
      },
      stored!,
      { expiresInDays: 1, passcode: false },
    );

    const card = await answerCard(t, 'confirm');
    const settled = await cardResult(t, card.id);

    expect(settled.payload.sparkResult).toMatchObject({ state: 'failed', url: null });
    expect(settled.payload.sparkResult?.message).toContain('no passcode protects it');
    expect(worker.fake.posts).toHaveLength(1);
  });

  it('refuses Markdown, a longer link than the service allows and a build with no service', async () => {
    await h.start('auto', ASKED, { shareOrigin: worker.origin });
    const notes = await shownPage('markdown', '# Notes');
    const page = await shownPage();

    const markdown = await h.call({ action: 'share', id: notes });
    const week = await h.call({ action: 'share', id: page, days: 7 });

    expect(markdown.text).toContain('Only HTML and SVG');
    expect(week.text).toContain('1 day(s), not 7');
    expect(worker.fake.posts).toEqual([]);
  });

  it('says sharing is not set up when there is no share service', async () => {
    await h.start('auto', ASKED);
    const id = await shownPage();

    const shared = await h.call({ action: 'share', id });

    expect(shared.result.isError).toBe(true);
    expect(shared.text).toContain('Sharing is not set up');
  });
});
