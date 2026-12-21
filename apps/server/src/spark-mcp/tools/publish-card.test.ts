import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PublishScope } from '../../ship/agent-push.ts';
import type { SparkToolContext } from '../tool.ts';
import { startBasis } from '../../workflow/publish-context.ts';
import { NOT_ALLOWED_ON_CARD, UNATTENDED_NO_PUBLISH } from './publish-card.ts';
import { pullRequestTool, pushTool } from './publish-tools.ts';

const { raise, push } = vi.hoisted(() => ({ raise: vi.fn(), push: vi.fn() }));
vi.mock('./terminal-run-start.ts', () => ({ raiseCommandCard: raise }));
vi.mock('../../ship/agent-push.ts', () => ({ pushForAgent: push }));
vi.mock('../../ship/git.ts', () => ({
  pickRemote: async () => ({ name: 'origin', url: 'git@github.com:o/r.git' }),
  remoteHasBranch: async () => true,
}));
vi.mock('../../persistence/chat-worktrees.ts', () => ({ chatWorktreeAt: async () => null }));
vi.mock('../../persistence/spark-rules.ts', async () => {
  const { NO_SPARK_RULES } = await import('../../spark-rules/resolve.ts');
  return { sparkRulesForRun: async () => ({ rules: NO_SPARK_RULES }) };
});

const task = { branch: 'spark/x', protectedBranches: ['main'], pull: null };
const scopeOf = (basis: PublishScope['basis']): PublishScope => ({
  basis,
  task,
  root: '/repo',
  opensPull: true,
  pushOnly: false,
});

function context(publish: PublishScope, unattended = false): SparkToolContext {
  return {
    deps: { db: {} } as SparkToolContext['deps'],
    scope: {
      ...(unattended ? { unattended: true } : {}),
      workspaceId: 'w',
      conversationId: 'c',
      runId: 'r',
      publish,
      actions: { signal: new AbortController().signal } as never,
      commands: { roots: [{ path: '/repo' }], home: '/home', agentMode: null } as never,
    },
  };
}

const pushed = {
  outcome: 'pushed',
  branch: 'spark/x',
  remote: 'origin',
  repo: 'o/r',
  message: 'Pushed',
  stoppedBy: null,
  output: '',
};

beforeEach(() => {
  vi.clearAllMocks();
  push.mockResolvedValue(pushed);
});

describe('spark_push in a custom agent’s chat', () => {
  it('asks on a card and pushes only when the user allows it', async () => {
    raise.mockResolvedValue({ outcome: 'selected', allowed: true, optionId: 'allow_once' });

    const result = await pushTool.run({}, context(scopeOf('card')));

    expect(raise).toHaveBeenCalledOnce();
    expect(raise.mock.calls[0]![1]).toMatchObject({
      kind: 'execute',
      title: 'git push origin spark/x',
    });
    expect(push).toHaveBeenCalledOnce();
    expect(result).toMatchObject({ pushed: true });
  });

  it('pushes nothing when the user does not allow it', async () => {
    raise.mockResolvedValue({ outcome: 'selected', allowed: false, optionId: 'reject_once' });

    await expect(pushTool.run({}, context(scopeOf('card')))).rejects.toThrow(NOT_ALLOWED_ON_CARD);
    expect(push).not.toHaveBeenCalled();
  });

  it('pushes nothing and raises no card in a run started by a schedule or a trigger', async () => {
    await expect(pushTool.run({}, context(scopeOf('card'), true))).rejects.toThrow(
      UNATTENDED_NO_PUBLISH,
    );
    expect(raise).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });

  it('pushes without a card for a gated agent at Full auto → PR', async () => {
    await pushTool.run({}, context(scopeOf('full_auto')));

    expect(raise).not.toHaveBeenCalled();
    expect(push).toHaveBeenCalledOnce();
  });
});

describe('spark_pull_request in a custom agent’s chat', () => {
  it('asks on a card and opens nothing when the user does not allow it', async () => {
    raise.mockResolvedValue({ outcome: 'selected', allowed: false, optionId: 'reject_once' });

    await expect(
      pullRequestTool.run(
        { title: 'Add export', body: 'Adds CSV export.' },
        context(scopeOf('card')),
      ),
    ).rejects.toThrow(NOT_ALLOWED_ON_CARD);
    expect(raise.mock.calls[0]![1]).toMatchObject({
      kind: 'execute',
      title: 'gh pr create --head spark/x',
    });
  });
});

describe('the publish basis a turn starts with', () => {
  const facts = {
    level: 'full-auto' as const,
    userRequest: 'Push it and open a pull request',
    followUpRound: false,
    workspaceId: 'w',
    identity: { threadId: 'c' },
    agentMode: 'bypassPermissions',
  };

  it('is none for a custom agent, so it is never told publishing is allowed', () => {
    expect(startBasis({ ...facts, provider: 'acp' })).toBeNull();
  });

  it('is unchanged for Claude', () => {
    expect(startBasis({ ...facts, provider: 'claude' })).toBe('requested');
  });
});
