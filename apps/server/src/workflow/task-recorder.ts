import { TODO_ACTIVITY, samePlan, type PlanEntry } from '@spark-outpost/contracts';
import { latestPlan } from '../persistence/artifacts.ts';
import type { Db } from '../persistence/db.ts';
import { addTaskLink, runTask, taskForWorkingRun, type RunTask } from '../persistence/tasks.ts';
import type { ProviderOutput } from '../providers/provider.ts';
import { nextPlanWrite, type StoredPlan } from '../tasks/plan-versions.ts';
import { adoptAgentPullRequest, type GitHubAccess } from '../tasks/agent-pull-request.ts';
import { findPullRequests } from '../tasks/pr-links.ts';
import { discoverAfterPush } from '../pr-tracking/after-turn.ts';
import type { Append } from './agent-turn.ts';
import { runEvents } from './run-events.ts';

type LinkOutput = Omit<Extract<ProviderOutput, { kind: 'link' }>, 'kind'>;

function linkOf(output: Extract<ProviderOutput, { kind: 'link' }>): LinkOutput {
  const { url, title, source, head } = output;
  return head ? { url, title, source, head } : { url, title, source };
}

export interface TaskRecorder {
  observe(output: ProviderOutput): Promise<void>;
  replied(text: string): Promise<void>;
  taskId(): Promise<string | null>;
  finished(): Promise<void>;
}

export interface TaskRecorderOptions {
  recordsPlan?: boolean;
  github?: GitHubAccess | undefined;
}

export function createTaskRecorder(
  db: Db,
  runId: string,
  request: string,
  append: Append,
  { recordsPlan = true, github }: TaskRecorderOptions = {},
): TaskRecorder {
  let task: RunTask | null | undefined;
  let latest: StoredPlan | null | undefined;
  let todo: readonly PlanEntry[] | null = null;

  const current = async (): Promise<RunTask | null> => {
    if (task === undefined) task = await runTask(db, runId);
    return task;
  };

  const ensure = async (): Promise<RunTask> => {
    const existing = await current();
    if (existing) return existing;
    const joined = await taskForWorkingRun(db, runId, request);
    task = joined.task;
    await append(
      runEvents.activity('task', 'task', { taskId: task.taskId, opened: joined.opened }),
    );
    return task;
  };

  const recordTodo = async (entries: PlanEntry[]) => {
    if (todo && samePlan(todo, entries)) return;
    todo = entries;
    await append(runEvents.activity('todo', TODO_ACTIVITY, { entries }), { todo: entries });
  };

  const recordPlan = async (entries: PlanEntry[]) => {
    if (!recordsPlan || (entries.length === 0 && !(await current()))) return;
    const { taskId } = await ensure();
    latest ??= await latestPlan(db, taskId);
    const write = nextPlanWrite(latest, entries, runId);
    if (!write) return;
    const body = { entries };
    await append(runEvents.activity('artifact:plan', 'plan', { version: write.version, body }), {
      artifact: { taskId, kind: 'plan', body, ...write },
    });
    latest = { version: write.version, entries, sourceRunId: runId };
  };

  const recordLink = async (link: LinkOutput) => {
    const owner = await current();
    if (!owner) return;
    const { head, ...fields } = link;
    const saved = await addTaskLink(db, owner.taskId, { kind: 'pr', ...fields });
    if (link.source === 'tool_output') {
      const opened = { url: saved.link.url, head, github };
      await adoptAgentPullRequest(db, runId, owner.taskId, opened).catch((error: unknown) =>
        console.error('Could not watch a pull request the agent opened', error),
      );
    }
    if (!saved.created) return;
    await append(
      runEvents.activity(`link:${saved.link.id}`, 'link', {
        url: saved.link.url,
        kind: saved.link.kind,
        title: saved.link.title,
        source: saved.link.source,
      }),
    );
  };

  return {
    async observe(output) {
      if (output.kind === 'step_started' && output.tool) await ensure();
      if (output.kind === 'plan') {
        await recordTodo(output.entries);
        await recordPlan(output.entries);
      }
      if (output.kind === 'link') {
        await recordLink(linkOf(output));
      }
    },
    async replied(text) {
      for (const pr of findPullRequests(text)) await recordLink({ ...pr, source: 'agent_text' });
    },
    async taskId() {
      return (await current())?.taskId ?? null;
    },
    async finished() {
      await discoverAfterPush(db, github, runId).catch((error: unknown) =>
        console.error('Could not look for pull requests on pushed branches', error),
      );
    },
  };
}
