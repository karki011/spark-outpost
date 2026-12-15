import { z } from 'zod';
import { connectionForPull, parsePullId } from '../../github-inbox/review/material.ts';
import { reviewForRun } from '../../github-inbox/review/views.ts';
import { connectionFor } from '../../ship/github/access.ts';
import { GITHUB_VIA, GitHubApiError, type GitHubConnection } from '../../ship/github/connection.ts';
import {
  listPulls,
  readGateSection,
  readPull,
  type PullSection,
  type Range,
} from '../../ship/github/pull-reads.ts';
import { pickRemote } from '../../ship/git.ts';
import { parseRemoteUrl, repoSlug, type RemoteRepo } from '../../ship/remote.ts';
import { redactValue } from '../../audit/redact.ts';
import { RESULT_MAX_CHARS, RESULT_MAX_ITEMS } from '../format.ts';
import { gitHubDepsFor } from '../deps.ts';
import {
  limitInput,
  offsetInput,
  sparkTool,
  SparkToolError,
  type SparkToolContext,
} from '../tool.ts';
import { findProject } from './project-tools.ts';

interface ProjectRepo {
  project: string;
  repo: RemoteRepo;
  connection: GitHubConnection;
}

const projectInput = z
  .string()
  .max(200)
  .optional()
  .describe("Camp name or id. Defaults to this chat's camp.");

async function projectRepo(
  context: SparkToolContext,
  reference: string | undefined,
): Promise<ProjectRepo> {
  const project = await findProject(context, reference);
  const remote = await pickRemote(project.rootPath, null).catch(() => null);
  const repo = remote ? parseRemoteUrl(remote.url) : null;
  if (!repo) throw new SparkToolError(`${project.name} has no GitHub remote.`);
  const connection = await connectionFor(gitHubDepsFor(context.deps, context.scope), repo);
  if (!connection) {
    throw new SparkToolError(
      `GitHub is not connected for ${repo.host}. Connect GitHub in Settings.`,
    );
  }
  return { project: project.name, repo, connection };
}

async function reading<T>(repo: RemoteRepo, missing: string, read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (error) {
    if (!(error instanceof GitHubApiError)) throw error;
    if (error.status === 404) {
      throw new SparkToolError(
        `GitHub found no ${missing} in ${repoSlug(repo)}, or this login can't see it.`,
      );
    }
    throw new SparkToolError(error.message);
  }
}

function clip(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

function pageOf<T>(list: { total: number; items: T[] }, range: Range) {
  const next = range.offset + list.items.length;
  return {
    total: list.total,
    offset: range.offset,
    items: list.items,
    ...(list.items.length && next < list.total ? { nextOffset: next } : {}),
  };
}

async function pullRequests(
  context: SparkToolContext,
  args: { project?: string | undefined; state: 'open' | 'closed' | 'all'; limit: number },
) {
  const { project, repo, connection } = await projectRepo(context, args.project);
  const pulls = await reading(repo, 'repository', () =>
    listPulls(connection, repo, args.state, args.limit),
  );
  return {
    project,
    repo: repoSlug(repo),
    via: GITHUB_VIA[connection.method],
    state: args.state,
    pulls,
  };
}

async function reviewRepo({ deps, scope }: SparkToolContext, number: number) {
  const review = scope.runId ? await reviewForRun(deps.db, scope.runId) : null;
  if (
    !review?.host ||
    review.workspaceId !== scope.workspaceId ||
    parsePullId(review.pull)?.number !== number
  ) {
    throw new SparkToolError('Only the pull request assigned to this review is available.');
  }
  const { linked, connection } = await connectionForPull(
    gitHubDepsFor(deps, scope),
    review.pull,
    review.host,
  );
  return { project: null, repo: linked.repo, connection };
}

function sectionResult(
  meta: {
    number: number;
    headSha: string;
    section: PullSection;
    repo: string;
    project: string | null;
    via: string;
  },
  total: number | null,
  rows: unknown[],
  range: Range,
  complete: boolean,
) {
  let items = rows.slice(0, RESULT_MAX_ITEMS);
  const result = () => {
    const next = range.offset + items.length;
    const more = total === null ? !complete : next < total;
    return {
      ...meta,
      total,
      offset: range.offset,
      items,
      ...(items.length && more ? { nextOffset: next } : {}),
      ...(meta.section === 'reviews' || meta.section === 'statuses' || meta.section === 'checks'
        ? { [`${meta.section}Complete`]: complete && !more }
        : {}),
      ...(!items.length && more ? { incomplete: true } : {}),
    };
  };
  while (items.length > 1 && JSON.stringify(redactValue(result())).length > RESULT_MAX_CHARS) {
    items = items.slice(0, Math.floor(items.length / 2));
  }
  return result();
}

async function pullRequest(
  context: SparkToolContext,
  args: {
    project?: string | undefined;
    number: number;
    offset: number;
    limit: number;
    maxChars: number;
    section?: PullSection | undefined;
  },
) {
  const { project, repo, connection } = context.scope.reviewRun
    ? await reviewRepo(context, args.number)
    : await projectRepo(context, args.project);
  const range = { offset: args.offset, limit: args.limit };
  const clipBody = <T extends { body: string }>(item: T) => ({
    ...item,
    body: clip(item.body, args.maxChars),
  });
  const origin = { project, repo: repoSlug(repo), via: GITHUB_VIA[connection.method] };
  const section = args.section;
  const missing = `pull request #${args.number}`;
  if (section === 'checks' || section === 'statuses' || section === 'reviews') {
    const page = await reading(repo, missing, () =>
      readGateSection(connection, repo, args.number, range, section),
    );
    const items = page.items.map((item) => ('body' in item ? clipBody(item) : item));
    return sectionResult(
      { ...origin, number: args.number, headSha: page.headSha, section },
      page.total,
      items,
      range,
      page.complete,
    );
  }
  const pull = await reading(repo, missing, () =>
    readPull(connection, repo, args.number, range, section),
  );
  const lists = {
    files: pull.files,
    reviewComments: { ...pull.reviewComments, items: pull.reviewComments.items.map(clipBody) },
    issueComments: { ...pull.issueComments, items: pull.issueComments.items.map(clipBody) },
  };
  if (section) {
    const { total, items } = lists[section];
    return sectionResult(
      { ...origin, number: pull.number, headSha: pull.headSha, section },
      total,
      items,
      range,
      true,
    );
  }
  return {
    ...origin,
    ...pull,
    reviews: pull.reviews.map(clipBody),
    body: clip(pull.body, args.maxChars),
    files: pageOf(lists.files, range),
    reviewComments: pageOf(lists.reviewComments, range),
    issueComments: pageOf(lists.issueComments, range),
  };
}

export const githubTools = [
  sparkTool({
    name: 'spark_pull_requests',
    privateData: async (args) => args.project !== undefined,
    needs: 'pull_requests',
    title: 'Pull requests',
    description:
      "Pull requests on a camp's GitHub repo (default: this chat's camp, open ones): number, title, author, draft, head → base, dates, review state, CI (passing, failing with names, pending, none) and whether it can merge.",
    input: {
      project: projectInput,
      state: z.enum(['open', 'closed', 'all']).default('open').describe('Which pull requests.'),
      limit: limitInput(10, 30),
    },
    run: (args, context) => pullRequests(context, args),
  }),
  sparkTool({
    name: 'spark_pr',
    privateData: async (args) => args.project !== undefined,
    needs: 'pull_requests',
    title: 'Pull request',
    description:
      "One pull request on a camp's GitHub repo (in Reviews, only the assigned PR, ignoring project): full headSha, CI checks and commit statuses, reviews, files and comments. For shortened lists request section from offset 0 and follow nextOffset. Section totals are null when unknown. Follow nextOffset until absent. A false completion flag on the last page means evidence is incomplete. Without section, offset/limit page files and both comment lists together.",
    input: {
      project: projectInput,
      number: z.number().int().positive().describe('Pull request number.'),
      section: z
        .enum(['checks', 'statuses', 'reviews', 'files', 'reviewComments', 'issueComments'])
        .optional(),
      offset: offsetInput,
      limit: limitInput(30, 100),
      maxChars: z
        .number()
        .int()
        .min(200)
        .max(4000)
        .default(1500)
        .describe('Longest body or comment text to return (200-4000).'),
    },
    run: (args, context) => pullRequest(context, args),
  }),
];
