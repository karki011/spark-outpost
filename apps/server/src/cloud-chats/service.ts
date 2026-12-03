import {
  cloudChatTitle,
  hostedRunViewSchema,
  newRunOptionsSchema,
  repositoryKey,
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
import { notStartedLine, signInLine, type CloudStarts } from './starts.ts';
import {
  addCloudChat,
  cloudChat,
  cloudStartOf,
  failCloudStart,
  findCloudChat,
  markCloudStart,
  recordCloudView,
} from './store.ts';

export interface CloudChatDeps {
  db: Db;
  workspaceId: string;
  sparks: HostedSparks;
  starts: CloudStarts;
}

interface Wanted {
  key: string | null;
  projectName: string | null;
}

const chatPath = (id: string) => `/api/spark-run/chats/${id}`;

export class CloudChatNotStartedError extends Error {}

export const CLOUD_START_DROPPED = 'That message was set aside. Send it again.';

export function createCloudChats({ db, workspaceId, sparks, starts }: CloudChatDeps) {
  const wanted = async (projectId: string | null): Promise<Wanted> => {
    if (!projectId) return { key: null, projectName: null };
    const project = await getProject(db, workspaceId, projectId);
    const url = await originUrlOf(project.rootPath);
    return { key: (url ? repositoryKey(url) : null) ?? '', projectName: project.name };
  };

  const targetOf = async (
    spark: Awaited<ReturnType<HostedSparks['list']>>[number],
    want: Wanted,
  ): Promise<CloudTarget> => {
    const base = { connectionId: spark.id, name: spark.name, repository: null };
    if (spark.status === 'new' || spark.status === 'signed-out') {
      return { ...base, available: false, reason: `Sign in to ${spark.name} first.` };
    }
    if (want.key === '') {
      return {
        ...base,
        available: false,
        reason: `${want.projectName} has no origin remote a hosted Spark can clone, so it can’t run in the cloud.`,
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
    if (chat.start === 'failed' || starts.busy(chat.id)) return { chat, view: null, problem: null };
    try {
      const view = await sparks.call(
        chat.connectionId,
        `${chatPath(chat.id)}/view`,
        hostedRunViewSchema,
      );
      if (chat.start === 'starting') await markCloudStart(db, workspaceId, chat.id, 'started');
      return await keep(chat, view);
    } catch (error) {
      if (chat.start === 'starting' && isMissing(error)) return waitingStart(chat);
      return { chat, view: null, problem: problemOf(chat, error) };
    }
  };

  const waitingStart = async (chat: CloudChat): Promise<CloudChatPage> => {
    const start = await cloudStartOf(db, workspaceId, chat.id);
    if (starts.pastDeadline(start)) {
      await failCloudStart(db, workspaceId, chat.id, start.attempt, notStartedLine(chat.sparkName));
      return { chat: await cloudChat(db, workspaceId, chat.id), view: null, problem: null };
    }
    return { chat, view: null, problem: null };
  };

  const keep = async (chat: CloudChat, view: HostedRunView): Promise<CloudChatPage> => {
    await recordCloudView(db, workspaceId, chat.id, view);
    return { chat: await cloudChat(db, workspaceId, chat.id), view, problem: null };
  };

  const act = async (id: string, path: string, body: unknown): Promise<CloudChatPage> => {
    const chat = await cloudChat(db, workspaceId, id);
    if (!chat.connectionId) throw new HostedSparkMissingError(signInLine(chat.sparkName));
    if (chat.start !== 'started') {
      throw new CloudChatNotStartedError('This chat hasn’t started yet.');
    }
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

  const opening = new Map<string, Promise<CloudChat>>();
  const dropped = new Set<string>();

  const open = async (request: StartCloudChatRequest): Promise<CloudChat> => {
    const saved = await findCloudChat(db, workspaceId, request.id);
    if (saved) {
      if (saved.start === 'starting') starts.begin(saved.id);
      return saved;
    }
    const spark = await sparks.get(request.connectionId);
    const target = await targetOf(spark, await wanted(request.projectId));
    if (!target.available) throw new BadRequestError(target.reason ?? 'This chat can’t run there.');
    const chat = await addCloudChat(db, workspaceId, {
      id: request.id,
      connectionId: spark.id,
      sparkName: spark.name,
      sparkOrigin: spark.origin,
      title: cloudChatTitle(request.task),
      projectId: request.projectId,
      repositoryId: target.repository,
      messageId: request.messageId,
      task: request.task,
    });
    if (chat.start === 'starting') starts.begin(chat.id);
    return chat;
  };

  return {
    async targets(projectId: string | null): Promise<CloudTarget[]> {
      const want = await wanted(projectId);
      return Promise.all((await sparks.list()).map((spark) => targetOf(spark, want)));
    },
    async settle(id: string): Promise<CloudChat | null> {
      for (;;) {
        await opening.get(id)?.catch(() => undefined);
        const saved = await findCloudChat(db, workspaceId, id);
        if (saved) return saved;
        if (opening.has(id)) continue;
        dropped.add(id);
        return null;
      }
    },
    start(request: StartCloudChatRequest): Promise<CloudChat> {
      const running = opening.get(request.id);
      if (running) return running;
      if (dropped.has(request.id)) {
        return Promise.reject(new BadRequestError(CLOUD_START_DROPPED));
      }
      const attempt = open(request)
        .catch((error: unknown) => {
          if (error instanceof BadRequestError) dropped.add(request.id);
          throw error;
        })
        .finally(() => opening.delete(request.id));
      opening.set(request.id, attempt);
      return attempt;
    },
    async retry(id: string): Promise<CloudChat> {
      const chat = await cloudChat(db, workspaceId, id);
      if (chat.start === 'started' || starts.busy(id)) return chat;
      await markCloudStart(db, workspaceId, id, 'starting');
      starts.begin(id);
      return cloudChat(db, workspaceId, id);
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
  if (error.kind === 'refused' && error.status === 403) {
    return `${chat.sparkName} doesn’t let the account signed in here see this chat.`;
  }
  if (error.kind === 'refused' && error.status === 404) {
    return `${chat.sparkName} no longer has this chat.`;
  }
  return error.message;
}

function isMissing(error: unknown): boolean {
  return error instanceof HostedSparkError && error.kind === 'refused' && error.status === 404;
}
