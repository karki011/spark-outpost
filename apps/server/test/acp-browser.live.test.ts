import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, type Page } from '@playwright/test';
import {
  browserHostResultSchemas,
  browserPlaceOf,
  type BrowserHostRequest,
} from '@spark-outpost/contracts';
import { describe, expect, it } from 'vitest';
import { createAcpProvider } from '../src/agents/acp/acp-provider.ts';
import { agentDefinitions } from '../src/agents/acp/agents.ts';
import { objectFields } from '../src/agents/acp/object-fields.ts';
import type { BrowserHost } from '../src/browser/host-client.ts';
import type { ProviderOutput, StoredSession } from '../src/providers/provider.ts';
import { startSparkMcpHost } from '../src/spark-mcp/host.ts';
import { replyText } from './fake-acp-support.ts';
import { sessionOf } from './live-session-support.ts';
import { recordedHooks, toolDeps } from './spark-mcp-support.ts';
import { createTestDb, ensureWorkerDatabase, startChat } from './support.ts';

const url = 'http://127.0.0.1:45678/';
const body = `<title>Scratch</title><button onclick="document.querySelector('output').textContent=crypto.randomUUID()">Generate</button><output></output>`;

function scratchHost(page: Page, calls: string[]): BrowserHost {
  const button = page.getByRole('button');
  async function handle(req: BrowserHostRequest) {
    if (req.op === 'open') {
      if (req.url !== url) throw new Error('Only the scratch URL is allowed');
      await page.goto(url);
    }
    const facts = {
      tabId: 'tab1',
      url: page.url(),
      place: browserPlaceOf(page.url()),
      title: await page.title(),
      owner: 'agent',
    };
    const target = { role: 'button', name: 'Generate', sensitive: false };
    switch (req.op) {
      case 'open':
        return { ...facts, status: 200, reused: false };
      case 'page':
        return { ...facts, target: req.ref === 'ref_1' ? target : null };
      case 'read': {
        const text =
          '- button "' +
          (await button.innerText()) +
          '" [ref_1]\n' +
          (await page.locator('output').innerText());
        return {
          ...facts,
          mode: req.mode,
          text,
          total: text.length,
          offset: 0,
          nextOffset: null,
          masked: 0,
        };
      }
      case 'act': {
        if (req.action !== 'click' || req.ref !== 'ref_1')
          throw new Error('Expected click on Generate');
        await button.click();
        return { ...facts, action: req.action, target, from: url, did: 'Clicked Generate' };
      }
      default:
        throw new Error('Unsupported scratch operation');
    }
  }
  return {
    async request(req: BrowserHostRequest) {
      const result = browserHostResultSchemas[req.op].parse(await handle(req));
      calls.push(req.op);
      return result as never;
    },
  };
}

describe.each(['claude', 'codex'] as const)('live %s browser', (id) => {
  it.runIf(process.env.SPARK_ACP_V2 === '1')(
    'uses Spark browser tools across two v2 turns',
    async ({ onTestFinished }) => {
      await ensureWorkerDatabase();
      const t = await createTestDb();
      onTestFinished(() => t.cleanup());
      const workdir = await realpath(await mkdtemp(join(tmpdir(), 'spark-browser-live-')));
      onTestFinished(() => rm(workdir, { recursive: true, force: true }));
      const browser = await chromium.launch();
      onTestFinished(() => browser.close());
      const page = await browser.newPage();
      await page.route('**/*', (route) =>
        route.request().url() === url
          ? route.fulfill({ contentType: 'text/html', body })
          : route.abort(),
      );
      const calls: string[] = [];
      const host = await startSparkMcpHost(toolDeps(t, { browser: scratchHost(page, calls) }));
      onTestFinished(() => host.close());
      const provider = createAcpProvider({ definition: agentDefinitions[id], sparkTools: host });
      onTestFinished(() => provider.sessions?.closeAll());
      const recorded = recordedHooks();
      onTestFinished(() => recorded.stop());
      const prompt =
        'Use only Spark MCP tools. Use spark_browser_open to open ' +
        url +
        ' then spark_browser_read to find the Generate button. Click it using spark_browser_act and use spark_browser_read again. Reply with just the generated UUID. No shell or file tools.';
      const chat = await startChat(t, prompt);
      await t.db.query('UPDATE runs SET provider=$2 WHERE id=$1', [chat.runId, id]);
      const versions: number[] = [];
      async function send(message: string, resume: StoredSession | null) {
        const outputs: ProviderOutput[] = [];
        for await (const output of provider.run({
          prompt: message,
          history: [],
          settings: { method: 'cli', model: null, modelLabel: null, effort: 'low' },
          signal: AbortSignal.timeout(75000),
          session: { workdir, resume, freshReason: null },
          live: { conversationId: chat.conversationId },
          projectRoots: [workdir],
          sparkScope: { workspaceId: t.workspaceId, ...chat, actions: recorded.hooks },
          audit: {
            message(direction, message) {
              if (direction !== 'from_agent') return;
              const { protocolVersion } = objectFields(objectFields(message).result);
              if (typeof protocolVersion === 'number') versions.push(protocolVersion);
            },
            stderr() {},
          },
        }))
          outputs.push(output);
        console.log(id, versions, calls, replyText(outputs).slice(0, 250));
        const marker = await page.locator('output').innerText({ timeout: 2000 });
        expect(marker).toMatch(/^[a-f0-9-]{36}$/);
        expect(replyText(outputs)).toContain(marker);
        return { session: sessionOf(outputs), marker };
      }
      const first = await send(prompt, null);
      expect(first.session).not.toBeNull();
      expect(calls.join(' ')).toMatch(/open .*read .*act .*read/);
      calls.length = 0;
      const second = await send(
        'On the same tab click Generate again via spark_browser_act, use spark_browser_read and reply with just the new UUID. Only use Spark browser tools.',
        first.session,
      );
      expect(second.marker).not.toBe(first.marker);
      expect(second.session?.sessionId).toBe(first.session?.sessionId);
      expect(calls.join(' ')).toMatch(/act .*read/);
      expect(versions).toEqual([2]);
    },
  );
});
