import { z } from 'zod';
import type { ModelFacts, ModelFactsMap } from '@spark-outpost/contracts';
import type { AgentCli, CliLocator } from './agent-cli.ts';
import { runCommandWithBuffer, type CommandResult } from '../../setup/command.ts';

const CATALOG_TIMEOUT_MS = 30_000;
const CATALOG_MAX_BUFFER = 16 * 1024 * 1024;

const catalogModelSchema = z.object({
  slug: z.string().min(1).max(200),
  visibility: z.string().optional(),
  default_reasoning_level: z.string().min(1).max(40).nullable().optional(),
  supported_reasoning_levels: z
    .array(z.object({ effort: z.string().min(1).max(40) }))
    .max(20)
    .optional(),
  additional_speed_tiers: z.array(z.string().max(40)).max(20).optional(),
  upgrade: z
    .object({
      model: z.string().min(1).max(200).nullable().optional(),
      retirement_at: z.string().nullable().optional(),
    })
    .nullable()
    .optional(),
});

const catalogSchema = z.object({ models: z.array(z.unknown()) });

const FAST_TIER = 'fast';

export type RunCatalog = (codexPath: string) => Promise<CommandResult>;

const runCatalog: RunCatalog = (codexPath) =>
  runCommandWithBuffer(codexPath, ['debug', 'models'], CATALOG_TIMEOUT_MS, CATALOG_MAX_BUFFER);

function isoDay(timestamp: string | null | undefined): string | null {
  if (!timestamp) return null;
  const parsed = new Date(timestamp);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString().slice(0, 10);
}

function factsOf(model: z.infer<typeof catalogModelSchema>): ModelFacts {
  const efforts = model.supported_reasoning_levels?.map((level) => level.effort);
  const retiresOn = isoDay(model.upgrade?.retirement_at);
  const successor = model.upgrade?.model ?? null;
  return {
    ...(efforts ? { efforts } : {}),
    ...(model.default_reasoning_level ? { defaultEffort: model.default_reasoning_level } : {}),
    ...(retiresOn ? { retiresOn } : {}),
    ...(successor ? { successor } : {}),
    ...(model.additional_speed_tiers
      ? { fast: model.additional_speed_tiers.includes(FAST_TIER) }
      : {}),
  };
}

export function codexCatalogFacts(stdout: string): ModelFactsMap | null {
  let json: unknown;
  try {
    json = JSON.parse(stdout);
  } catch {
    return null;
  }
  const catalog = catalogSchema.safeParse(json);
  if (!catalog.success) return null;
  const facts: ModelFactsMap = {};
  for (const entry of catalog.data.models) {
    const model = catalogModelSchema.safeParse(entry);
    if (!model.success || model.data.visibility === 'hide') continue;
    facts[model.data.slug] = factsOf(model.data);
  }
  return facts;
}

export async function readCodexModelFacts(
  codexPath: string,
  run: RunCatalog = runCatalog,
): Promise<ModelFactsMap | null> {
  const result = await run(codexPath).catch(() => null);
  if (!result || result.code !== 0) return null;
  return codexCatalogFacts(result.stdout);
}

export async function readAgentModelFacts(
  definition: { cli: AgentCli | null },
  locate: CliLocator,
): Promise<ModelFactsMap | null> {
  if (definition.cli !== 'codex') return null;
  const path = await locate(definition.cli);
  return path ? readCodexModelFacts(path) : null;
}
