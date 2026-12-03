import {
  cloudChatTitle,
  hostedRunViewSchema,
  newRunOptionsSchema,
  repositoryKey,
  startHostedRunResponseSchema,
  type CloudChat,
  type CloudChatPage,
  type CloudTarget,
  type HostedCardAnswer,
  type HostedRunView,
  type StartCloudChatRequest,
} from '@spark-outpost/contracts';
import { BadRequestError } from '../api/validation.ts';
import type { Db } from '../persistence/db.ts';
import { getProject } from '../projects/projects.ts';
import { originUrlOf } from '../projects/repo-scan.ts';
import { HostedSparkError } from '../hosted-sparks/client.ts';
import { HostedSparkMissingError, type HostedSparks } from '../hosted-sparks/service.ts';
import { addCloudChat, cloudChat, recordCloudView } from './store.ts';

export interface CloudChatDeps {
  db: Db;
  workspaceId: string;
  sparks: HostedSparks;
}

interface Wanted {
  key: string | null;
  projectName: string | null;
}

const chatPath = (id: string) => `/api/spark-run/chats/${id}`;

function signInLine(name: string): string {
  return `Sign in to ${name} to see this chat.`;
}

export function createCloudChats({ db, workspaceId, sparks }: CloudChatDeps) {
  const wanted = async (projectId: string | null): Promise<Wanted> => {
    if (!projectId) return { key: null, projectName: null };
    const project = await getProject(db, workspaceId, projectId);
    const url = await originUrlOf(project.rootPath);
    return { key: url ? repositoryKey(url) : '', projectName: project.name };
  };

  const targetOf = async (
    spark: Awaited<ReturnType<HostedSparks['list']>>[number],
    want: Wanted,
  ): Promise<CloudTarget> => {
    const base = { connectionId: spark.id, name: spark.name, repository: null };
    if (spark.status !== 'connected') {
      return { ...base, available: false, reason: `Sign in to ${spark.name} first.` };
    }
    if (want.key === '') {
      return {
        ...base,
        available: false,
        reason: `${want.projectName} has no origin remote, so it can’t run in the cloud.`,
      };
    }
    try {
      const options = await sparks.call(spark.id, '/api/spark-run/new-run', newRunOptionsSchema);
      if (!options.canStart) return { ...base, available: false, reason: options.reason };
      if (want.key === null) return { ...base, available: true, reason: null };
      const match = options.repositories.find(
        (repository) => repository.id.toLowerCase() === want.key,
      );
      return match
        ? { ...base, available: true, reason: null, repository: match.id }
        : {
            ...base,
            available: false,
            reason: `${spark.name} doesn’t offer ${want.projectName}. Its admin lists the repositories it can clone.`,
          };
    } catch (error) {
      if (!(error instanceof HostedSparkError)) throw error;
      return { ...base, available: false, reason: error.message };
    }
  };

  const page = async (chat: CloudChat): Promise<CloudChatPage> => {
    if (!chat.connectionId) return { chat, view: null, problem: signInLine(chat.sparkName) };
    try {
      const view = await sparks.call(
        chat.connectionId,
        `${chatPath(chat.id)}/view`,
        hostedRunViewSchema,
      );
      return await keep(chat, view);
    } catch (error) {
      return { chat, view: null, problem: problemOf(chat, error) };
    }
  };

  const keep = async (chat: CloudChat, view: HostedRunView): Promise<CloudChatPage> => {
    await recordCloudView(db, workspaceId, chat.id, view);
    return { chat: await cloudChat(db, workspaceId, chat.id), view, problem: null };
  };

  const act = async (id: string, path: string, body: unknown): Promise<CloudChatPage> => {
    const chat = await cloudChat(db, workspaceId, id);
    if (!chat.connectionId) throw new HostedSparkMissingError(signInLine(chat.sparkName));
    const view = await sparks.call(
      chat.connectionId,
      `${chatPath(id)}${path}`,
      hostedRunViewSchema,
      {
        method: 'POST',
        body,
      },
    );
    return keep(chat, view);
  };

  return {
    async targets(projectId: string | null): Promise<CloudTarget[]> {
      const want = await wanted(projectId);
      return Promise.all((await sparks.list()).map((spark) => targetOf(spark, want)));
    },
    async start(request: StartCloudChatRequest): Promise<CloudChat> {
      const spark = await sparks.get(request.connectionId);
      const target = await targetOf(spark, await wanted(request.projectId));
      if (!target.available)
        throw new BadRequestError(target.reason ?? 'This chat can’t run there.');
      await sparks.call(spark.id, '/api/spark-run/new-run', startHostedRunResponseSchema, {
        method: 'POST',
        body: {
          id: request.id,
          messageId: request.messageId,
          task: request.task,
          repositoryId: target.repository,
        },
      });
      return addCloudChat(db, workspaceId, {
        id: request.id,
        connectionId: spark.id,
        sparkName: spark.name,
        sparkOrigin: spark.origin,
        title: cloudChatTitle(request.task),
        projectId: request.projectId,
        repositoryId: target.repository,
      });
    },
    page: async (id: string) => page(await cloudChat(db, workspaceId, id)),
    send: (id: string, messageId: string, text: string) =>
      act(id, '/messages', { messageId, text }),
    stop: (id: string) => act(id, '/stop', {}),
    answer: (id: string, cardId: string, answer: HostedCardAnswer) =>
      act(id, `/cards/${cardId}`, answer),
  };
}

function problemOf(chat: CloudChat, error: unknown): string {
  if (error instanceof HostedSparkMissingError) return signInLine(chat.sparkName);
  if (!(error instanceof HostedSparkError)) throw error;
  if (error.kind === 'signed-out') return signInLine(chat.sparkName);
  if (error.kind === 'refused' && error.status === 404) {
    return `${chat.sparkName} no longer has this chat.`;
  }
  return error.message;
}

export type CloudChats = ReturnType<typeof createCloudChats>;
