export interface Hint {
  repoId: string;
  numbers: number[];
  sha?: string;
  delivery: string;
}

const MAX_BYTES = 2 * 1024 * 1024;
const MAX_PULLS = 100;
const SHA = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/i;

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function positive(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function pullNumber(value: unknown): value is number {
  return positive(value) && value <= 2_147_483_647;
}

function configuredId(value: string) {
  return positive(Number(value)) && String(Number(value)) === value;
}

async function readBody(request: Request) {
  if (Number(request.headers.get('content-length')) > MAX_BYTES) return null;
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_BYTES) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

function targets(event: string | null, payload: Record<string, unknown>) {
  if (event === 'pull_request' && payload.action === 'edited') {
    const fields = Object.keys(record(payload.changes));
    if (fields.length && fields.every((name) => name === 'title' || name === 'body')) return null;
  }
  switch (event) {
    case 'pull_request':
    case 'pull_request_review':
    case 'pull_request_review_comment':
    case 'pull_request_review_thread':
    case 'issue_comment': {
      const issue = record(payload.issue);
      if (event === 'issue_comment' && !issue.pull_request) return null;
      const pull = event === 'issue_comment' ? issue : record(payload.pull_request);
      return pullNumber(pull.number) ? { numbers: [pull.number] } : null;
    }
    case 'check_run':
    case 'check_suite':
    case 'workflow_run':
    case 'status': {
      const run = event === 'status' ? payload : record(payload[event]);
      const sha = event === 'status' ? run.sha : run.head_sha;
      const numbers = new Set<number>();
      if (event !== 'status' && Array.isArray(run.pull_requests)) {
        for (const pull of run.pull_requests) {
          const number = record(pull).number;
          if (pullNumber(number)) numbers.add(number);
          if (numbers.size === MAX_PULLS) break;
        }
      }
      if (typeof sha === 'string' && SHA.test(sha))
        return { numbers: [...numbers], sha: sha.toLowerCase() };
      return numbers.size ? { numbers: [...numbers] } : null;
    }
    default:
      return null;
  }
}

const reply = (status: number) => new Response(null, { status });

export async function receive(
  request: Request,
  secret: string,
  repoId: string,
  installationId: string,
  deliver: (hint: Hint) => Promise<void>,
): Promise<Response> {
  if (request.method !== 'POST') return reply(405);
  if (
    !secret?.trim() ||
    !configuredId(repoId) ||
    (installationId !== 'repo-hook' && !configuredId(installationId))
  )
    return reply(503);
  const signature = request.headers.get('x-hub-signature-256');
  if (!signature || !/^sha256=[0-9a-f]{64}$/i.test(signature)) return reply(401);
  const bytes = await readBody(request).catch(() => undefined);
  if (bytes === undefined) return reply(400);
  if (bytes === null) return reply(413);
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify'],
  );
  const mac = Uint8Array.from(signature.slice(7).match(/../g)!, (pair) => parseInt(pair, 16));
  if (!(await crypto.subtle.verify('HMAC', key, mac, bytes))) return reply(401);

  let payload: Record<string, unknown>;
  try {
    payload = record(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)));
  } catch {
    return reply(400);
  }
  const id = record(payload.repository).id;
  if (!positive(id) || String(id) !== repoId) return reply(204);
  const installation = record(payload.installation).id;
  if (
    installationId === 'repo-hook'
      ? 'installation' in payload
      : !positive(installation) || String(installation) !== installationId
  )
    return reply(204);
  const target = targets(request.headers.get('x-github-event'), payload);
  if (!target) return reply(204);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const delivery = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join(
    '',
  );
  try {
    await deliver({ repoId, ...target, delivery });
    return reply(202);
  } catch {
    return reply(503);
  }
}
