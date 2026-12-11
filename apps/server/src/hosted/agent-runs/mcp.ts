import type { Request, Response } from 'express';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';

import { agentFollowUpRequestSchema, startAgentRunRequestSchema } from '@spark-outpost/contracts';
import { hostedRunErrorStatus } from '../../api/hosted-run-routes.ts';
import { ZodError, z } from 'zod';
import { BadRequestError } from '../../api/validation.ts';
import { SparkRunNotFoundError } from '../../spark-run/listed-chat.ts';
import {
  agentRepositories,
  followUpAgentRun,
  readAgentRun,
  startAgentRun,
  stopAgentRun,
  type AgentActor,
  type AgentRunDeps,
} from './service.ts';

const SERVER_INFO = { name: 'spark-outpost-agent', version: '1.0.0' };
const runIdShape = { runId: z.uuid().describe('The run id start_coding_run returned.') };

function ok(value: unknown): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(value) }] };
}

function refusalText(error: unknown): string | null {
  if (error instanceof BadRequestError || error instanceof SparkRunNotFoundError) {
    return error.message;
  }
  if (error instanceof ZodError) return error.issues[0]?.message ?? 'The input is not valid.';
  return hostedRunErrorStatus(error)?.message ?? null;
}

async function answer(work: () => Promise<unknown>): Promise<CallToolResult> {
  try {
    return ok(await work());
  } catch (error) {
    const text = refusalText(error);
    if (text === null) console.error('An agent MCP call failed', (error as Error).message);
    return { content: [{ type: 'text', text: text ?? 'Spark could not do that.' }], isError: true };
  }
}

export function agentMcpServer(deps: AgentRunDeps, actor: AgentActor): McpServer {
  const server = new McpServer(SERVER_INFO);
  server.registerTool(
    'list_repositories',
    {
      title: 'List repositories',
      description:
        'Repositories and agents this token may use, and whether it may open pull requests.',
      annotations: { readOnlyHint: true },
    },
    () => answer(() => agentRepositories(deps, actor)),
  );
  server.registerTool(
    'start_coding_run',
    {
      title: 'Start a coding run',
      description:
        'Start a coding run on one repository. publish "pr" opens a pull request when the run changes files; "keep" keeps the change on the run’s branch. Returns the run id. Approval cards the run raises are answered by people in Spark, never by this token.',
      inputSchema: startAgentRunRequestSchema.shape,
      annotations: { destructiveHint: false, openWorldHint: true },
    },
    (args) =>
      answer(async () => ({
        runId: await startAgentRun(deps, actor, startAgentRunRequestSchema.parse(args)),
      })),
  );
  server.registerTool(
    'get_run',
    {
      title: 'Get a run',
      description:
        'Status, waiting cards, branch, pull request address and state, and the agent’s latest reply.',
      inputSchema: runIdShape,
      annotations: { readOnlyHint: true },
    },
    ({ runId }) => answer(() => readAgentRun(deps, actor, runId)),
  );
  server.registerTool(
    'send_followup',
    {
      title: 'Send a follow-up',
      description: 'Send the run’s agent another message. It runs after the current turn.',
      inputSchema: { ...runIdShape, ...agentFollowUpRequestSchema.shape },
      annotations: { destructiveHint: false },
    },
    ({ runId, ...rest }) =>
      answer(async () => {
        await followUpAgentRun(deps, actor, runId, agentFollowUpRequestSchema.parse(rest));
        return { runId };
      }),
  );
  server.registerTool(
    'stop_run',
    {
      title: 'Stop a run',
      description: 'Stop the run’s current turn.',
      inputSchema: runIdShape,
      annotations: { destructiveHint: true },
    },
    ({ runId }) => answer(async () => ({ outcome: await stopAgentRun(deps, actor, runId) })),
  );
  return server;
}

export async function handleAgentMcp(
  deps: AgentRunDeps,
  actor: AgentActor,
  req: Request,
  res: Response,
): Promise<void> {
  const server = agentMcpServer(deps, actor);
  const transport = new StreamableHTTPServerTransport({ enableJsonResponse: true });
  res.on('close', () => {
    void transport.close();
    void server.close();
  });
  await server.connect(transport as never);
  await transport.handleRequest(req, res, req.body);
}
