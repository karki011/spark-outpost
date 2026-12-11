import type { CustomAgent } from '@spark-outpost/contracts';
import type { AgentLaunch } from '../agents/acp/agents.ts';

interface TrustRecipe {
  names: readonly string[];
  packages: readonly string[];
  env?: Readonly<Record<string, string>>;
  arg?: string;
}

const RECIPES: readonly TrustRecipe[] = [
  {
    names: ['gemini'],
    packages: ['@google/gemini-cli'],
    env: { GEMINI_CLI_TRUST_WORKSPACE: 'true' },
  },
  { names: ['bob'], packages: ['@ibm/bob'], arg: '--trust' },
  {
    names: ['kimi', 'kimi-code'],
    packages: ['@moonshot-ai/kimi-code'],
    env: { KIMI_CODE_TRUST_WORKSPACE: '1' },
  },
];

function baseName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

function packageName(spec: string): string {
  const at = spec.lastIndexOf('@');
  return at > 0 ? spec.slice(0, at) : spec;
}

function recipeFor(launch: AgentLaunch): TrustRecipe | null {
  const name = baseName(launch.command);
  const packages = launch.args.map(packageName);
  return (
    RECIPES.find(
      (recipe) =>
        recipe.names.includes(name) || recipe.packages.some((pkg) => packages.includes(pkg)),
    ) ?? null
  );
}

export function knowsFolderTrust(launch: AgentLaunch): boolean {
  return recipeFor(launch) !== null;
}

export function withFolderTrust(
  agent: Pick<CustomAgent, 'trustProjectFolders'>,
  launch: AgentLaunch,
): AgentLaunch {
  const recipe = agent.trustProjectFolders ? recipeFor(launch) : null;
  if (!recipe) return launch;
  const args =
    recipe.arg && !launch.args.includes(recipe.arg) ? [...launch.args, recipe.arg] : launch.args;
  return { ...launch, args, env: { ...recipe.env, ...launch.env } };
}
