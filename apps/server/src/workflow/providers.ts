import { createAcpProvider } from '../agents/acp/acp-provider.ts';
import { createIdleAgents, type IdleAgents } from '../agents/acp/idle-agents.ts';
import { agentDefinitions, type AgentDefinition } from '../agents/acp/agents.ts';
import { ZAI_MODELS } from '../agents/acp/zai.ts';
import { FAKE_PROVIDER_NAME, createFakeProvider } from '../providers/fake.ts';
import type { Provider, ProviderTurn } from '../providers/provider.ts';
import { childEnvironment } from '../setup/environment.ts';
import type { SecretStore } from '../setup/secrets.ts';
import type { AgentRuntime, SparkToolsAccess } from '../agents/acp/spark-tools.ts';
import { cliSignedIn, type CliLocator } from '../agents/acp/agent-cli.ts';
import type { LoginShellEnv } from '../agents/acp/agent-env.ts';

const FAKE_ACP_TRIGGER = '#build';

type Secrets = Pick<SecretStore, 'get'>;
import type { McpBearer } from '../mcp/launch.ts';
import type { CustomAgentLauncher } from '../custom-agents/launch.ts';

const FAKE_AGENT_MODELS: Partial<Record<AgentDefinition['id'], [string, string][]>> = {
  zai: ZAI_MODELS.map((model) => [model.slot, model.label]),
};

function fakeKeyEnvironment(definition: AgentDefinition): Partial<AgentDefinition> {
  if (!definition.keyEnvironment) return {};
  const models = FAKE_AGENT_MODELS[definition.id];
  return {
    keyEnvironment: async () => ({
      ...childEnvironment(process.env),
      ...(models ? { FAKE_ACP_MODELS: JSON.stringify(models) } : {}),
    }),
  };
}

function fakeAcpProvider(
  definition: AgentDefinition,
  script: string,
  idleAgents: IdleAgents,
  secrets?: Secrets,
  sparkTools?: SparkToolsAccess,
  mcpBearer?: McpBearer,
): Provider {
  return createAcpProvider({
    idleAgents,
    definition: {
      ...definition,
      ...fakeKeyEnvironment(definition),
    },
    launch: { command: process.execPath, args: ['--import', import.meta.resolve('tsx'), script] },
    env: { ...childEnvironment(process.env), FAKE_ACP_PROVIDER: definition.id },
    cancelGraceMs: 2_000,
    ...(secrets ? { secrets } : {}),
    ...(sparkTools ? { sparkTools } : {}),
    ...(mcpBearer ? { mcpBearer } : {}),
  });
}

function signedInTo(cli: AgentDefinition['cli'], locateCli?: CliLocator) {
  return cli === null ? Promise.resolve(null) : cliSignedIn(cli, locateCli);
}

function usesAcp(turn: ProviderTurn): boolean {
  return turn.prompt.includes(FAKE_ACP_TRIGGER) || turn.live?.continuation === true;
}

function crewFake(fake: Provider, acp: Provider): Provider {
  return {
    name: acp.name,
    run: (turn) => (usesAcp(turn) ? acp : fake).run(turn),
    ...(acp.sessions ? { sessions: acp.sessions } : {}),
  };
}

export function createProviders(
  runtime: AgentRuntime,
  fakeAcpAgent?: string,
  secrets?: Secrets,
  sparkTools?: SparkToolsAccess,
  locateCli?: CliLocator,
  loginEnv?: LoginShellEnv,
  mcpBearer?: McpBearer,
  customAgentLaunch?: CustomAgentLauncher,
): Map<string, Provider> {
  const fake = createFakeProvider();
  const providers = new Map<string, Provider>([[FAKE_PROVIDER_NAME, fake]]);
  const idleAgents = createIdleAgents();
  for (const definition of Object.values(agentDefinitions)) {
    if (runtime === 'acp') {
      providers.set(
        definition.id,
        createAcpProvider({
          definition,
          idleAgents,
          signedIn: () => signedInTo(definition.cli, locateCli),
          ...(locateCli ? { locateCli } : {}),
          ...(loginEnv ? { loginEnv } : {}),
          ...(secrets ? { secrets } : {}),
          ...(sparkTools ? { sparkTools } : {}),
          ...(mcpBearer ? { mcpBearer } : {}),
          ...(customAgentLaunch ? { customAgentLaunch } : {}),
        }),
      );
    } else if (!fakeAcpAgent) {
      providers.set(definition.id, fake);
    } else {
      const acp = fakeAcpProvider(
        definition,
        fakeAcpAgent,
        idleAgents,
        secrets,
        sparkTools,
        mcpBearer,
      );
      providers.set(definition.id, crewFake(fake, acp));
    }
  }
  return providers;
}
