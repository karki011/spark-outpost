import os from 'node:os';
import type { ProviderConnection, ProviderId } from '@spark-outpost/contracts';
import { redactText } from '../audit/redact.ts';
import { catalogEntry, type CatalogEntry } from '../providers/catalog.ts';
import type { RunCommand } from './command.ts';
import { KeychainWaitingError } from './keychain.ts';
import type { SecretStore } from './secrets.ts';
import { locateCli, type ApiEndpoints } from './verify.ts';
import { zaiFailureReason } from './zai-key.ts';
import { messagesRequest } from './messages-request.ts';
import { zaiModelId } from '../agents/acp/zai.ts';
import { floorModel } from '../model-access/floor-model.ts';
import { readStoredEndpoint, type StoredEndpoint } from '../agents/acp/custom-endpoint.ts';
import { askEndpoint } from './custom-endpoint-check.ts';
import { classifyFailure } from '../agents/acp/provider-failures.ts';

export interface TestMessageDeps {
  run: RunCommand;
  loginShell: string | null;
  endpoints: ApiEndpoints;
  secrets: SecretStore;
}

export interface TestOutcome {
  ok: boolean;
  message: string;
}

const PROMPT = 'Reply with the single word OK.';
const CLI_TIMEOUT_MS = 90_000;
const API_TIMEOUT_MS = 30_000;

function answered(startedAt: number, model: string | null): TestOutcome {
  const seconds = ((Date.now() - startedAt) / 1000).toFixed(1);
  return {
    ok: true,
    message: `Test message answered in ${seconds} s${model ? ` by ${model}` : ''}`,
  };
}

function testModel(provider: ProviderId, connection: ProviderConnection): string | null {
  return floorModel(connection.models, provider)?.id ?? null;
}

function modelArgs(flag: string, model: string | null): string[] {
  return model ? [flag, model] : [];
}

function failedWith(reason: string): TestOutcome {
  return { ok: false, message: `The test message failed: ${redactText(reason)}` };
}

const KEYCHAIN_TEST_REASON =
  'macOS is still asking to let Spark use the keychain. Click Always Allow in that prompt, then test again.';

async function storedKey(
  entry: CatalogEntry,
  deps: TestMessageDeps,
): Promise<string | null | KeychainWaitingError> {
  try {
    return await deps.secrets.get(entry.id);
  } catch (error) {
    if (error instanceof KeychainWaitingError) return error;
    throw error;
  }
}

function httpReason(entry: CatalogEntry, status: number): string {
  if (status === 401) return `${entry.maker} rejected the stored key (401). Verify the key again.`;
  if (status === 429)
    return `${entry.maker} is rate limiting this key (429). Wait a minute, then try again.`;
  return `${entry.maker} responded with ${status}.`;
}

interface ClaudeResult {
  is_error?: unknown;
  result?: unknown;
  modelUsage?: unknown;
}

function firstModel(modelUsage: unknown): string | null {
  if (!modelUsage || typeof modelUsage !== 'object') return null;
  return Object.keys(modelUsage)[0] ?? null;
}

function parseClaudeResult(stdout: string): ClaudeResult | null {
  try {
    return JSON.parse(stdout) as ClaudeResult;
  } catch {
    return null;
  }
}

type ClaudeAttempt =
  { ok: true; model: string | null; startedAt: number } | { ok: false; reason: string };

async function askClaudeCli(
  entry: CatalogEntry,
  path: string,
  model: string | null,
  deps: TestMessageDeps,
): Promise<ClaudeAttempt> {
  const startedAt = Date.now();
  const result = await deps.run(
    path,
    ['-p', PROMPT, ...modelArgs('--model', model), '--output-format', 'json'],
    CLI_TIMEOUT_MS,
  );
  if (result.timedOut) {
    return {
      ok: false,
      reason: `\`${entry.cli}\` didn't answer within ${CLI_TIMEOUT_MS / 1000} seconds.`,
    };
  }
  const parsed = parseClaudeResult(result.stdout);
  if (result.code !== 0 || !parsed || parsed.is_error) {
    const detail = typeof parsed?.result === 'string' ? parsed.result : result.stderr.trim();
    return { ok: false, reason: detail || `\`${entry.cli}\` exited with code ${result.code}.` };
  }
  return { ok: true, model: firstModel(parsed.modelUsage), startedAt };
}

const CLAUDE_FALLBACKS = ['sonnet', 'opus', 'haiku'];

function atLimit(reason: string): boolean {
  const kind = classifyFailure({ text: reason })?.kind;
  return kind === 'quota' || kind === 'rate_limited';
}

function limitedModelText(model: string | null): string {
  return model ? `The model \`${model}\`` : 'Your default model';
}

function answeredAfterLimit(
  attempt: { model: string | null; startedAt: number },
  tried: string,
  limited: { model: string | null; reason: string },
): TestOutcome {
  const answer = answered(attempt.startedAt, attempt.model ?? tried);
  return {
    ok: true,
    message: `${answer.message}. ${limitedModelText(limited.model)} is at its limit: ${redactText(limited.reason)} Pick another model for new chats below.`,
  };
}

async function testClaudeCli(
  entry: CatalogEntry,
  model: string | null,
  deps: TestMessageDeps,
): Promise<TestOutcome> {
  const path = await locateCli(entry.cli, deps.run, deps.loginShell);
  if (!path) return failedWith(`\`${entry.cli}\` is no longer on your PATH.`);
  const first = await askClaudeCli(entry, path, model, deps);
  if (first.ok) return answered(first.startedAt, first.model);
  if (!atLimit(first.reason)) return failedWith(first.reason);
  for (const fallback of CLAUDE_FALLBACKS.filter((alias) => !model?.includes(alias))) {
    const retry = await askClaudeCli(entry, path, fallback, deps);
    if (retry.ok) return answeredAfterLimit(retry, fallback, { model, reason: first.reason });
    if (!atLimit(retry.reason)) break;
  }
  return failedWith(first.reason);
}

function jsonLines(stdout: string): unknown[] {
  return stdout
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.startsWith('{'))
    .flatMap((line) => {
      try {
        return [JSON.parse(line) as unknown];
      } catch {
        return [];
      }
    });
}

function findString(value: unknown, key: string): string | null {
  if (!value || typeof value !== 'object') return null;
  for (const [name, inner] of Object.entries(value)) {
    if (name === key && typeof inner === 'string' && inner) return inner;
    const nested = findString(inner, key);
    if (nested) return nested;
  }
  return null;
}

function hasValue(value: unknown, key: string, expected: string): boolean {
  if (!value || typeof value !== 'object') return false;
  return Object.entries(value).some(
    ([name, inner]) => (name === key && inner === expected) || hasValue(inner, key, expected),
  );
}

function codexError(events: unknown[]): string | null {
  for (const event of events) {
    const type = findString(event, 'type') ?? '';
    if (/error|failed/i.test(type)) return findString(event, 'message') ?? type;
  }
  return null;
}

async function testCodexCli(
  entry: CatalogEntry,
  model: string | null,
  deps: TestMessageDeps,
): Promise<TestOutcome> {
  const path = await locateCli(entry.cli, deps.run, deps.loginShell);
  if (!path) return failedWith(`\`${entry.cli}\` is no longer on your PATH.`);
  const startedAt = Date.now();
  const result = await deps.run(
    path,
    [
      'exec',
      '--skip-git-repo-check',
      '--ephemeral',
      '-s',
      'read-only',
      '--json',
      '-C',
      os.tmpdir(),
      ...modelArgs('-m', model),
      PROMPT,
    ],
    CLI_TIMEOUT_MS,
  );
  if (result.timedOut) {
    return failedWith(`\`${entry.cli}\` didn't answer within ${CLI_TIMEOUT_MS / 1000} seconds.`);
  }
  const events = jsonLines(result.stdout);
  const error = codexError(events);
  const replied = events.some((event) => hasValue(event, 'type', 'agent_message'));
  if (!replied && !error && result.code === 0) {
    return failedWith(`\`${entry.cli}\` finished without replying.`);
  }
  if (result.code !== 0 || error) {
    return failedWith(
      error ?? (result.stderr.trim() || `\`${entry.cli}\` exited with code ${result.code}.`),
    );
  }
  const answeredBy = events.map((event) => findString(event, 'model')).find(Boolean) ?? model;
  return answered(startedAt, answeredBy);
}

async function postJson(
  deps: TestMessageDeps,
  url: string,
  headers: Record<string, string>,
  body: unknown,
) {
  return deps.endpoints.fetch(
    new Request(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
    }),
    { signal: AbortSignal.timeout(API_TIMEOUT_MS) },
  );
}

function keyedTestRequest(
  entry: CatalogEntry,
  key: string,
  model: string,
  deps: TestMessageDeps,
): Promise<Response> {
  if (entry.id === 'zai') {
    const request = messagesRequest(
      deps.endpoints.zaiBaseUrl,
      { header: 'bearer', key },
      zaiModelId(model) ?? model,
      PROMPT,
    );
    return deps.endpoints.fetch(request, { signal: AbortSignal.timeout(API_TIMEOUT_MS) });
  }
  return entry.id === 'claude'
    ? postJson(
        deps,
        `${deps.endpoints.anthropicBaseUrl}/v1/messages`,
        { 'x-api-key': key, 'anthropic-version': '2023-06-01' },
        {
          model,
          max_tokens: 16,
          messages: [{ role: 'user', content: PROMPT }],
        },
      )
    : postJson(
        deps,
        `${deps.endpoints.openaiBaseUrl}/v1/chat/completions`,
        { authorization: `Bearer ${key}` },
        {
          model,
          max_completion_tokens: 16,
          messages: [{ role: 'user', content: PROMPT }],
        },
      );
}

async function testCustomEndpoint(secret: string, deps: TestMessageDeps): Promise<TestOutcome> {
  let endpoint: StoredEndpoint;
  try {
    endpoint = readStoredEndpoint(secret);
  } catch (error) {
    return failedWith(
      error instanceof Error ? error.message : 'the stored settings are unreadable.',
    );
  }
  const startedAt = Date.now();
  const reply = await askEndpoint(endpoint, deps.endpoints, API_TIMEOUT_MS);
  return reply.ok ? answered(startedAt, reply.model) : failedWith(reply.reason);
}

async function testApiKey(
  entry: CatalogEntry,
  connection: ProviderConnection,
  deps: TestMessageDeps,
): Promise<TestOutcome> {
  const key = await storedKey(entry, deps);
  if (key instanceof KeychainWaitingError) return failedWith(KEYCHAIN_TEST_REASON);
  if (!key) return failedWith('the stored key is missing from the keychain. Verify the key again.');
  if (entry.id === 'custom') return testCustomEndpoint(key, deps);
  const model = testModel(entry.id, connection) ?? connection.model;
  if (!model) return failedWith('no default model is selected.');
  const startedAt = Date.now();
  let response: Response;
  try {
    response = await keyedTestRequest(entry, key, model, deps);
  } catch {
    return failedWith(`couldn't reach ${entry.maker}. Check your internet connection.`);
  }
  const payload = (await response.json().catch(() => null)) as { model?: unknown } | null;
  if (!response.ok) {
    const zai = entry.id === 'zai' ? zaiFailureReason(response.status, payload) : null;
    return failedWith(zai ?? httpReason(entry, response.status));
  }
  return answered(startedAt, typeof payload?.model === 'string' ? payload.model : model);
}

export async function sendTestMessage(
  provider: ProviderId,
  connection: ProviderConnection,
  deps: TestMessageDeps,
): Promise<TestOutcome> {
  const entry = catalogEntry(provider);
  if (connection.method === 'api_key') return testApiKey(entry, connection, deps);
  const model = testModel(provider, connection);
  return provider === 'claude'
    ? testClaudeCli(entry, model, deps)
    : testCodexCli(entry, model, deps);
}
