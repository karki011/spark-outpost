import { liveIdleMs } from './live-connections.ts';
import { assertSignedIn } from './auth-status.ts';
import type { LiveConnection } from './live-connection.ts';
import type { ProviderTurn } from '../../providers/provider.ts';
import type { AcpProviderOptions } from './acp-provider.ts';
import { changedParts, connectionKey } from './connection-key.ts';
import { auditCodexInstructions, withCodexSpark } from './spark-instructions.ts';
import { liveTools } from './live-tools.ts';
import { discardScratch, type LaunchPlan } from './turn-launch.ts';

function signature(options: AcpProviderOptions, turn: ProviderTurn, plan: LaunchPlan) {
  const scope = turn.sparkScope;
  if (
    !scope?.pilot ||
    turn.mode === 'do' ||
    turn.changesProject ||
    turn.stepEdits ||
    turn.sparkWork ||
    scope.testRun ||
    scope.unattended ||
    !scope.assistant ||
    !scope.readOnly ||
    !scope.conversationId ||
    !scope.runId ||
    !options.sparkTools?.restore ||
    !options.sparkTools.port ||
    !plan.workspace.spark ||
    !plan.scratch ||
    plan.browsing ||
    plan.workspace.policy ||
    turn.session ||
    turn.live ||
    turn.projectRoots?.length ||
    turn.userMcp?.length ||
    turn.userPlugins?.length ||
    turn.settings.method !== 'cli' ||
    !['claude', 'codex'].includes(options.definition.id)
  )
    return null;
  return {
    ...plan.key,
    ...connectionKey({
      cwd: null,
      workspace: scope.workspaceId,
      chat: scope.conversationId,
      host: options.sparkTools.port,
      settings: turn.settings,
    }),
  };
}

interface Held {
  connection: LiveConnection;
  conversationId: string;
  runId: string;
  key: NonNullable<ReturnType<typeof signature>>;
  expires: number;
  timer: NodeJS.Timeout;
}

export function createPilotWarm(idleMs = liveIdleMs()) {
  let held: Held | undefined;
  let closed = false;
  const release = () => {
    if (held) clearTimeout(held.timer);
    held = undefined;
  };
  const clear = async (id?: string) => {
    if (!held || (id && held.conversationId !== id)) return;
    const { connection } = held;
    release();
    await connection
      .discard()
      .catch(() => connection.kill())
      .catch(() => undefined);
  };
  return {
    clear,
    currentPilot: () => held?.runId,
    async discardPilot(runId: string) {
      if (held?.runId === runId) await clear();
    },
    conversations: () => (held ? [held.conversationId] : []),
    workdirs: () => (held ? [held.connection.home] : []),
    async shutdown() {
      closed = true;
      await clear();
    },
    keep(
      options: AcpProviderOptions,
      turn: ProviderTurn,
      plan: LaunchPlan,
      connection: LiveConnection,
    ) {
      const scope = turn.sparkScope;
      if (
        closed ||
        held ||
        !scope?.pilot ||
        !scope.runId ||
        !scope.conversationId ||
        !connection.tools ||
        connection.gone() ||
        !connection.opened() ||
        connection.waiting() ||
        connection.background?.busy() ||
        turn.signal.aborted
      )
        return false;
      const key = signature(options, turn, plan);
      if (!key) return false;
      connection.tools.grant.revoke();
      const timer = setTimeout(() => void clear(), idleMs);
      timer.unref();
      held = {
        key,
        connection,
        runId: scope.runId,
        conversationId: scope.conversationId,
        timer,
        expires: Date.now() + idleMs,
      };
      return true;
    },
    async take(options: AcpProviderOptions, turn: ProviderTurn, plan: LaunchPlan) {
      const scope = turn.sparkScope;
      if (!held || !scope?.pilot) return;
      const key = signature(options, turn, plan);
      const { connection } = held;
      const live = connection.tools;
      const opened = connection.opened();
      if (
        !key ||
        !opened ||
        !live ||
        !options.sparkTools?.restore ||
        held.runId !== turn.pilotPrevious ||
        Date.now() >= held.expires ||
        connection.gone() ||
        connection.waiting() ||
        connection.background?.busy() ||
        changedParts(held.key, key).length
      ) {
        void clear();
        return;
      }
      release();
      let restored: typeof live.grant | undefined;
      try {
        turn.signal.throwIfAborted();
        await assertSignedIn(connection.ctx, opened.init, options.definition.name);
        turn.signal.throwIfAborted();
        const grant = await options.sparkTools.restore(scope, live.key);
        restored = grant;
        if (
          closed ||
          connection.gone() ||
          connection.waiting() ||
          (grant.offered ?? null) !== live.offered
        ) {
          grant.revoke();
          await connection.discard().catch(() => connection.kill());
          return;
        }
        const tools = { ...live.hint, grant: { ...grant, token: live.grant.token } };
        connection.tools = liveTools(tools);
        turn.signal.throwIfAborted();
        if (options.definition.id === 'codex')
          auditCodexInstructions(
            turn.audit,
            withCodexSpark(plan.workspace.repo?.codex ?? null, turn.spark, plan.workspace.spark),
          );
        await discardScratch(plan);
        turn.signal.throwIfAborted();
        plan.workspace.home = connection.home;
        plan.workspace.cwd = connection.home;
        return { connection, tools };
      } catch (error) {
        restored?.revoke();
        await connection.discard().catch(() => connection.kill());
        await discardScratch(plan);
        throw error;
      }
    },
  };
}
