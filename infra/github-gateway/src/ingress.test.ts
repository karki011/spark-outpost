import { createHash, createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { receive, type Hint } from './ingress.ts';

const secret = 'local signature fixture';
const sha = '8a'.repeat(20);
const repo = { repository: { id: 1400927700, full_name: 'example/project' } };
const example = { ...repo, pull_request: { number: 27, body: 'révision 🛠' } };
const signed = (body: string) =>
  'sha256=' + createHmac('sha256', secret).update(body).digest('hex');

function webhook(event: string, payload: unknown = example) {
  const body = typeof payload === 'string' ? payload : JSON.stringify(payload);
  return new Request('https://gateway.example/github', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Hub-Signature-256': signed(body),
      'X-GitHub-Event': event,
      'X-GitHub-Delivery': 'first',
    },
    body,
  });
}

async function send(request: Request, installationId = 'repo-hook') {
  const hints: Hint[] = [];
  const response = await receive(
    request,
    secret,
    String(repo.repository.id),
    installationId,
    async (hint) => {
      hints.push(hint);
    },
  );
  return { status: response.status, hints };
}

describe('GitHub webhook receiver', () => {
  it('authenticates exact bytes before decoding and never uses the delivery header as identity', async () => {
    const raw = JSON.stringify(example, null, 2);
    const original = webhook('pull_request', raw);
    const replay = webhook('pull_request', raw);
    replay.headers.set('X-GitHub-Delivery', 'replay');
    const tampered = webhook('pull_request', raw);
    tampered.headers.set('X-Hub-Signature-256', signed(JSON.stringify(example)));
    const expected = {
      status: 202,
      hints: [
        {
          repoId: '1400927700',
          numbers: [27],
          delivery: createHash('sha256').update(raw).digest('hex'),
        },
      ],
    };
    expect(await send(original)).toEqual(expected);
    expect(await send(replay)).toEqual(expected);
    expect(await send(tampered)).toEqual({ status: 401, hints: [] });
  });

  it('rejects missing, malformed and mismatched signatures before JSON parsing', async () => {
    for (const invalid of [null, 'sha1=abcdef', 'sha256=' + 'x'.repeat(64), signed('bad')]) {
      const request = webhook('pull_request', '{');
      if (invalid === null) request.headers.delete('X-Hub-Signature-256');
      else request.headers.set('X-Hub-Signature-256', invalid);
      expect(await send(request)).toEqual({ status: 401, hints: [] });
    }
    expect(await send(webhook('pull_request', '{'))).toEqual({ status: 400, hints: [] });
  });

  it('bounds the body even if content length is absent or wrong', async () => {
    const raw = 'x'.repeat(2 * 1024 * 1024 + 1);
    for (const length of [null, '1', String(raw.length)]) {
      const request = webhook('pull_request', raw);
      if (length) request.headers.set('content-length', length);
      expect(await send(request)).toEqual({ status: 413, hints: [] });
    }
  });

  it('fails closed for missing secrets and malformed installation or repository configuration', async () => {
    const sink = vi.fn(async () => {});
    for (const [key, id, installation] of [
      ['', '1400927700', 'repo-hook'],
      [secret, '1400927700', ''],
      [secret, '*', 'repo-hook'],
    ] as const) {
      expect((await receive(webhook('pull_request'), key, id, installation, sink)).status).toBe(
        503,
      );
    }
    expect(sink).not.toHaveBeenCalled();
  });

  it('requires the exact signed repo and installation and isolates app events from the repo pilot', async () => {
    const app = { ...example, installation: { id: 33 } };
    expect((await send(webhook('pull_request', app), '33')).status).toBe(202);
    for (const [payload, installation] of [
      [app, 'repo-hook'],
      [example, '33'],
      [app, '42'],
      [{ ...example, installation: null }, 'repo-hook'],
      [{ ...app, repository: { id: 20 } }, '33'],
      [{ ...app, installation: { id: '33' } }, '33'],
    ] as const) {
      expect(await send(webhook('pull_request', payload), installation)).toEqual({
        status: 204,
        hints: [],
      });
    }
  });

  it.each([
    'pull_request',
    'pull_request_review',
    'pull_request_review_comment',
    'pull_request_review_thread',
  ])('extracts the signed PR number from %s', async (event) => {
    expect((await send(webhook(event))).hints).toMatchObject([{ numbers: [27] }]);
  });

  it('ignores ordinary issues, pings, unrelated events and malformed targets', async () => {
    for (const [event, payload] of [
      ['ping', {}],
      ['push', example],
      ['issue_comment', { ...repo, issue: { number: 2 } }],
      ['pull_request', { ...repo, pull_request: { number: -1 } }],
      ['status', { ...repo, sha: 'not-a-sha' }],
      ['workflow_run', { ...repo, workflow_run: { pull_requests: [{ number: 2 ** 54 }] } }],
    ] as const) {
      expect(await send(webhook(event, payload))).toEqual({ status: 204, hints: [] });
    }
    expect(
      (
        await send(
          webhook('issue_comment', {
            ...repo,
            issue: { number: 5, pull_request: { url: 'redacted' } },
          }),
        )
      ).hints,
    ).toMatchObject([{ numbers: [5] }]);
  });

  it.each(['check_run', 'check_suite', 'workflow_run'])(
    'maps %s to distinct pull numbers and head SHA',
    async (event) => {
      const payload = {
        ...repo,
        [event]: {
          head_sha: sha,
          pull_requests: [
            { number: 2 },
            { number: 2 },
            { number: 5 },
            { number: 0 },
            { number: '3' },
          ],
        },
      };
      expect((await send(webhook(event, payload))).hints).toMatchObject([{ numbers: [2, 5], sha }]);
      expect(
        (await send(webhook(event, { ...repo, [event]: { head_sha: sha, pull_requests: [] } })))
          .hints,
      ).toMatchObject([{ numbers: [], sha }]);
    },
  );

  it('bounds the hint to the watch database integer range and the desktop batch size', async () => {
    const payload = {
      ...repo,
      check_run: {
        pull_requests: [
          { number: 2 ** 31 },
          ...Array.from({ length: 120 }, (_, i) => ({ number: i + 1 })),
        ],
      },
    };
    const { hints } = await send(webhook('check_run', payload));
    expect(hints[0]?.numbers).toEqual(Array.from({ length: 100 }, (_, i) => i + 1));
  });

  it('targets a commit status by SHA alone', async () => {
    expect((await send(webhook('status', { ...repo, sha }))).hints).toMatchObject([
      { numbers: [], sha },
    ]);
  });

  it('only acknowledges acceptance after delivery and keeps failures private', async () => {
    const response = await receive(
      webhook('pull_request'),
      secret,
      '1400927700',
      'repo-hook',
      async () => {
        throw Error('private');
      },
    );
    expect(response.status).toBe(503);
    expect(await response.text()).toBe('');
  });
});

it('ignores edits to the description and title but wakes on a changed base', async () => {
  const edit = (changes: object) =>
    send(webhook('pull_request', { ...example, action: 'edited', changes }));
  expect(await edit({ body: { from: 'old' } })).toEqual({ status: 204, hints: [] });
  expect(await edit({ title: { from: 'old' }, body: { from: 'old' } })).toEqual({
    status: 204,
    hints: [],
  });
  expect((await edit({ base: { ref: 'main' }, body: { from: 'old' } })).status).toBe(202);
});
