import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { fakeGitHub, type FakePull } from '../../apps/server/test/fake-github.ts';
import type { FakeGitHubApp } from '../../apps/server/test/fake-github-app.ts';
import type { DevStatusMode, FakeDevelopment } from '../../apps/server/test/fake-jira-dev.ts';
import { jevAnswers, type StubRequest } from './jev-stub.ts';
import { ARTIFACT_SHARE_SERVICE_PATH } from '../../packages/contracts/src/index.ts';
import {
  OWN_SHARE_HOST,
  OWN_SHARE_UPLOAD_KEY,
  REJECTED_KEY_MARKER,
  STUB_PORT,
  X_API_KEY_MODEL,
} from './stub-config.ts';
import { SLACK_LEGACY_USER_SCOPES, fakeSlack } from '../../apps/server/test/fake-slack.ts';
import { ticketFakes } from './ticket-stub.ts';
import { handleGoogle, handlesGoogle } from './google-stub.ts';
import { handleZoom, handlesZoom } from './zoom-stub.ts';
import { handleHostedSpark, handlesHostedSpark } from './hosted-spark-stub.ts';
import { removeTestTmpdirWhenStopped } from './test-tmpdir.ts';
import { BUSY_TITLE, fakeShareService } from '../../apps/server/test/fake-share-service.ts';

const anthropicModels = {
  data: [
    { id: 'claude-opus-5-5', display_name: 'Claude Opus 5.5' },
    { id: 'claude-sonnet-5', display_name: 'Claude Sonnet 5' },
    { id: 'claude-haiku-4-5', display_name: 'Claude Haiku 4.5' },
  ],
};

const openaiModels = { data: [{ id: 'gpt-5-codex' }, { id: 'gpt-5' }, { id: 'gpt-5-mini' }] };

const typesafeModels = {
  models: [
    { name: 'jev-latest', description: 'Latest stable Jev', release_date: '2026-01-01' },
    { name: 'jev-preview', description: 'Newest Jev build', release_date: '2026-01-01' },
  ],
};

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

async function systemOne(req: IncomingMessage, res: ServerResponse) {
  let text = '';
  for await (const chunk of req) text += String(chunk);
  send(res, 200, {
    model: 'jev-stub',
    answers: jevAnswers(JSON.parse(text) as StubRequest),
    usage: { input_tokens: text.length / 4, output_tokens: 0 },
  });
}

function credential(req: IncomingMessage): string {
  return String(req.headers['x-api-key'] ?? req.headers.authorization ?? '');
}

async function customMessage(req: IncomingMessage, res: ServerResponse) {
  let text = '';
  for await (const chunk of req) text += String(chunk);
  const { model } = JSON.parse(text) as { model: string };
  if (model === 'missing-model') return send(res, 404, { error: { message: 'model not found' } });
  if (model === X_API_KEY_MODEL && !req.headers['x-api-key']) {
    return send(res, 401, { error: { message: 'send the key in x-api-key' } });
  }
  send(res, 200, { type: 'message', model, content: [{ type: 'text', text: 'OK' }] });
}

let github = fakeGitHub();

const shares = fakeShareService();
shares.answer = (share) =>
  share.received.title.includes(BUSY_TITLE)
    ? { status: 429, body: { error: 'rate_limited' } }
    : null;
const ownShares = fakeShareService();
ownShares.uploadKey = OWN_SHARE_UPLOAD_KEY;

async function updatePull(req: IncomingMessage, res: ServerResponse, number: number) {
  let text = '';
  for await (const chunk of req) text += String(chunk);
  const pull = github.pulls.find((entry) => entry.number === number);
  if (!pull) return send(res, 404, { error: 'no such pull request' });
  Object.assign(pull, JSON.parse(text || '{}') as Partial<FakePull>);
  send(res, 200, pull);
}
async function addPull(req: IncomingMessage, res: ServerResponse) {
  let text = '';
  for await (const chunk of req) text += String(chunk);
  const fields = JSON.parse(text || '{}') as Partial<FakePull> & { number: number };
  const pull: FakePull = {
    owner: 'acme',
    repo: 'widgets',
    title: `PR ${fields.number}`,
    body: '',
    head: `spark/pr-${fields.number}`,
    base: 'main',
    draft: false,
    state: 'open',
    html_url: `https://github.com/acme/widgets/pull/${fields.number}`,
    openedBy: 'octo-cli',
    via: 'gh_cli',
    ...fields,
  };
  github.pulls.push(pull);
  send(res, 201, pull);
}
async function setApp(req: IncomingMessage, res: ServerResponse) {
  let text = '';
  for await (const chunk of req) text += String(chunk);
  const { revoke, ...fields } = JSON.parse(text || '{}') as Partial<FakeGitHubApp> & {
    revoke?: boolean;
  };
  Object.assign(github.app, fields);
  if (revoke) github.app.revokeAccess();
  send(res, 200, { ok: true });
}
const tickets = ticketFakes();
async function setDevelopment(req: IncomingMessage, res: ServerResponse) {
  let text = '';
  for await (const chunk of req) text += String(chunk);
  const { key, development } = JSON.parse(text) as { key: string; development: FakeDevelopment };
  tickets.development(key, development);
  send(res, 200, { ok: true });
}
async function setJiraWorkflow(req: IncomingMessage, res: ServerResponse) {
  let text = '';
  for await (const chunk of req) text += String(chunk);
  const { project, statuses } = JSON.parse(text) as {
    project: string;
    statuses: Record<string, 'new' | 'indeterminate' | 'done'>;
  };
  tickets.jiraWorkflow(project, statuses);
  send(res, 200, { ok: true });
}
async function serviceNowFaults(req: IncomingMessage, res: ServerResponse) {
  let text = '';
  for await (const chunk of req) text += String(chunk);
  tickets.serviceNowFaults(JSON.parse(text) as { denied?: string[]; limited?: number });
  send(res, 200, { ok: true });
}
let slack = fakeSlack();

const ACP_REGISTRY = {
  version: '1.0.0',
  agents: [
    {
      id: 'spark-test-agent',
      name: 'Spark Test Agent',
      version: '1.0.0',
      distribution: {
        npx: { package: 'spark-test-agent-not-installed@1.0.0', args: ['--acp'] },
      },
    },
  ],
};

const server = createServer((req, res) => {
  const path = (req.url ?? '').split('?')[0];
  if (path === '/health') return send(res, 200, { ok: true });
  if (path === '/github-test/pulls' && req.method === 'POST') return void addPull(req, res);
  if (path === '/github-test/pulls') return send(res, 200, github.pulls);
  const pullNumber = /^\/github-test\/pulls\/(\d+)$/.exec(path ?? '')?.[1];
  if (pullNumber && req.method === 'POST') return void updatePull(req, res, Number(pullNumber));
  if (path === '/github-test/app' && req.method === 'POST') return void setApp(req, res);
  if (path === '/github-test/reset') {
    github = fakeGitHub();
    return send(res, 200, { ok: true });
  }
  if (path === '/acp-registry/registry.json') return send(res, 200, ACP_REGISTRY);
  if (path?.startsWith('/github/')) {
    return void github.handle(req, res, (req.url ?? '').slice('/github'.length));
  }
  if (path && handlesGoogle(path)) return void handleGoogle(req, res, path);
  if (path && handlesZoom(path)) return void handleZoom(req, res, path);
  if (path && handlesHostedSpark(path)) return void handleHostedSpark(req, res, path);
  if (path === '/slack-test/reset') {
    slack = fakeSlack();
    return send(res, 200, { ok: true });
  }
  if (path === '/slack-test/legacy-scopes') {
    slack.userScopes = SLACK_LEGACY_USER_SCOPES;
    return send(res, 200, { ok: true });
  }
  if (path === '/slack-test/posted') return send(res, 200, slack.posted);
  if (path === '/slack-test/authorize') {
    const wanted = new URL(req.url ?? '', 'http://stub').searchParams;
    slack.oauth.deny = wanted.get('deny');
    return send(res, 200, { redirect: slack.oauth.authorize(wanted.get('url') ?? '') });
  }
  if (path === '/slack-test/oauth') {
    const { access, refresh, requests, revoked } = slack.oauth;
    return send(res, 200, { access, refresh, requests, revoked });
  }
  if (path === '/slack-test/end-sign-in') {
    slack.oauth.access = null;
    slack.oauth.failRefresh = 'invalid_refresh_token';
    return send(res, 200, { ok: true });
  }
  if (path?.startsWith('/slack/api/')) return void slack.handle(req, res);
  if (path === '/tickets-test/reset') {
    tickets.reset();
    return send(res, 200, { ok: true });
  }
  if (path === '/tickets-test/confluence-off') {
    tickets.confluenceReachable(false);
    return send(res, 200, { ok: true });
  }
  if (path === '/tickets-test/servicenow-writes') {
    return send(res, 200, { writes: tickets.serviceNowWrites() });
  }
  if (path === '/tickets-test/servicenow' && req.method === 'POST') {
    return void serviceNowFaults(req, res);
  }
  if (path === '/tickets-test/hierarchy') {
    tickets.hierarchy();
    return send(res, 200, { ok: true });
  }
  if (path === '/tickets-test/created-by-me') {
    tickets.createdByMe();
    return send(res, 200, { ok: true });
  }
  if (path === '/tickets-test/volume') {
    tickets.volume();
    return send(res, 200, { ok: true });
  }
  if (path === '/tickets-test/slow-creates') {
    const wanted = new URL(req.url ?? '', 'http://stub').searchParams;
    tickets.slowCreates(Number(wanted.get('delay') ?? 0), Number(wanted.get('failures') ?? 0));
    return send(res, 200, { ok: true });
  }
  if (path === '/tickets-test/development' && req.method === 'POST') {
    return void setDevelopment(req, res);
  }
  if (path === '/tickets-test/dev-status') {
    const mode = new URL(req.url ?? '', 'http://stub').searchParams.get('mode');
    tickets.devStatusMode(mode as DevStatusMode);
    return send(res, 200, { ok: true });
  }
  if (path === '/tickets-test/jira-workflow' && req.method === 'POST') {
    return void setJiraWorkflow(req, res);
  }
  if (path === '/tickets-test/deny-assign') {
    tickets.denyAssign('API');
    return send(res, 200, { ok: true });
  }
  if (path && tickets.handles(path)) return void tickets.handle(req, res, path);
  if (path?.startsWith('/v1/shares') || path === ARTIFACT_SHARE_SERVICE_PATH) {
    const service = req.headers.host === OWN_SHARE_HOST ? ownShares : shares;
    return void service.handle(req, res);
  }
  if (credential(req).includes(REJECTED_KEY_MARKER))
    return send(res, 401, { error: 'invalid key' });
  if (path === '/anthropic/v1/models') return send(res, 200, anthropicModels);
  if (path === '/anthropic/v1/messages' && req.method === 'POST') {
    return send(res, 200, { model: 'claude-opus-5-5', content: [{ type: 'text', text: 'OK' }] });
  }
  if (path === '/zai/v1/messages' && req.method === 'POST') {
    return send(res, 200, { model: 'glm-5.3-flash', content: [{ type: 'text', text: 'OK' }] });
  }
  if (path === '/custom/v1/messages' && req.method === 'POST') return void customMessage(req, res);
  if (path === '/openai/v1/models') return send(res, 200, openaiModels);
  if (path === '/typesafe/v1/models') return send(res, 200, typesafeModels);
  if (path === '/typesafe/v1/systemone' && req.method === 'POST') return void systemOne(req, res);
  return send(res, 404, { error: 'not found' });
});

server.listen(STUB_PORT, '127.0.0.1');
removeTestTmpdirWhenStopped();
