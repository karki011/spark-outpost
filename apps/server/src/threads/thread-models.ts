import {
  providerIdSchema,
  shownModelName,
  type ModelOption,
  type ThreadStartedWith,
} from '@spark-outpost/contracts';
import { getCapabilities, resolveChatSettingsOf } from '../persistence/chat-settings.ts';
import type { Queryable } from '../persistence/db.ts';

type NamedModel = Pick<ModelOption, 'id' | 'label'> & { description?: string | null };

export interface ThreadModel {
  model: string | null;
  modelName: string | null;
  effort: string | null;
}

export const AGENT_DEFAULT_EFFORT = 'the agent’s default';

export function modelNameIn(models: readonly NamedModel[], model: string | null): string | null {
  if (model === null) return null;
  const option = models.find((candidate) => candidate.id === model);
  return option ? shownModelName({ ...option, description: option.description ?? null }) : null;
}

async function offeredModels(
  db: Queryable,
  workspaceId: string,
  providers: readonly string[],
): Promise<Map<string, readonly NamedModel[]>> {
  const known = [...new Set(providers)].flatMap((provider) => {
    const parsed = providerIdSchema.safeParse(provider);
    return parsed.success ? [parsed.data] : [];
  });
  const found = await Promise.all(
    known.map(async (provider) => {
      const capabilities = await getCapabilities(db, workspaceId, provider);
      return [provider, capabilities?.models ?? []] as const;
    }),
  );
  return new Map(found);
}

export async function threadModels(
  db: Queryable,
  workspaceId: string,
  threads: readonly { id: string; startedWith: ThreadStartedWith }[],
): Promise<Map<string, ThreadModel>> {
  const ids = threads.map((thread) => thread.id);
  const [settings, models] = await Promise.all([
    resolveChatSettingsOf(db, workspaceId, ids),
    offeredModels(
      db,
      workspaceId,
      threads.map((thread) => thread.startedWith.provider),
    ),
  ]);
  return new Map(
    threads.map(({ id, startedWith }) => {
      const current = settings.get(id);
      const chosen = startedWith.model
        ? { model: startedWith.model, effort: startedWith.effort ?? null }
        : { model: current?.model ?? null, effort: startedWith.effort ?? current?.effort ?? null };
      const offered = models.get(startedWith.provider) ?? [];
      return [id, { ...chosen, modelName: modelNameIn(offered, chosen.model) }];
    }),
  );
}
