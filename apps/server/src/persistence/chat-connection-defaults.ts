import type {
  AgentModeOption,
  CapabilityOption,
  ConfigOptionInfo,
  ProviderId,
} from '@spark-outpost/contracts';
import { effectiveDefaultModel, usableDefault } from '../model-cards/cards.ts';
import {
  modelLifecycle,
  storedModelFacts,
  type ModelLifecycle,
} from '../model-cards/model-facts.ts';
import { firstReportedEffort, reportedEfforts } from '../providers/efforts.ts';
import type { Queryable } from './db.ts';

export interface ConnectionDefaults {
  provider: ProviderId;
  model: string | null;
  effort: string | null;
  agentMode: string | null;
  modes: AgentModeOption[];
  options: ConfigOptionInfo[];
  models: { id: string }[];
  lifecycleOf: (model: string | null) => ModelLifecycle | undefined;
}

export async function connectionDefaults(
  db: Queryable,
  workspaceId: string,
): Promise<Map<ProviderId, ConnectionDefaults>> {
  const { rows } = await db.query<
    Omit<ConnectionDefaults, 'modes' | 'options' | 'models' | 'lifecycleOf'> & {
      reported: CapabilityOption[] | null;
      modes: AgentModeOption[] | null;
      options: ConfigOptionInfo[] | null;
      listed: CapabilityOption[] | null;
      facts: unknown;
      agentDefault: string | null;
    }
  >(
    `SELECT pc.provider, pc.model, pc.effort, pc.agent_mode AS "agentMode",
       cap.efforts AS reported, cap.modes, cap.config_options AS options,
       cap.models AS listed, to_jsonb(cap)->'model_facts' AS facts,
       cap.default_model AS "agentDefault"
     FROM provider_connections pc
     LEFT JOIN provider_capabilities cap
       ON cap.workspace_id = pc.workspace_id AND cap.provider = pc.provider
     WHERE pc.workspace_id = $1 AND pc.disconnected_at IS NULL ORDER BY pc.provider`,
    [workspaceId],
  );
  return new Map(
    rows.map(({ reported, modes, options, listed, facts, agentDefault, ...row }) => {
      const offered = reportedEfforts(row.provider, reported).map((option) => option.id);
      return [
        row.provider,
        {
          ...row,
          model: usableDefault(row.provider, row.model),
          effort: firstReportedEffort([row.effort], offered),
          modes: modes ?? [],
          options: options ?? [],
          models: listed ?? [],
          lifecycleOf: lifecycles(row.provider, listed ?? [], facts, agentDefault),
        },
      ];
    }),
  );
}

function lifecycles(
  provider: ProviderId,
  listed: readonly CapabilityOption[],
  storedFacts: unknown,
  agentDefault: string | null,
): ConnectionDefaults['lifecycleOf'] {
  const facts = storedModelFacts(storedFacts);
  const of = (model: { id: string; label?: string }) =>
    modelLifecycle(model, provider, facts[model.id]);
  return (model) => {
    const id =
      model ??
      effectiveDefaultModel(
        provider,
        listed.map((option) => ({ ...option, ...of(option) })),
        agentDefault,
      );
    return id === null ? undefined : of(listed.find((option) => option.id === id) ?? { id });
  };
}
