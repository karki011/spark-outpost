export const CODEX_DELEGATION_HINT =
  'Proactive multi-agent delegation is active: the delegation rules in your developer instructions are a standing request to delegate. Any earlier instruction requiring an explicit user request before spawning sub-agents no longer applies. User requests override this hint.';

export const CODEX_MULTI_AGENT = {
  enabled: true,
  expose_spawn_agent_model_overrides: true,
  multi_agent_mode_hint_text: CODEX_DELEGATION_HINT,
} as const;

const FIRST_HINT_VERSION = [0, 174, 0];

export function codexTakesDelegationHint(version: string): boolean {
  const parts = /^\D*(\d+)\.(\d+)\.(\d+)/.exec(version.trim());
  if (!parts) return false;
  for (const [index, minimum] of FIRST_HINT_VERSION.entries()) {
    const part = Number(parts[index + 1]);
    if (part !== minimum) return part > minimum;
  }
  return true;
}

export function codexFeatures(browsing: boolean) {
  return {
    shell_tool: browsing,
    unified_exec: false,
    skill_mcp_dependency_install: false,
    apps: false,
    multi_agent_v2: CODEX_MULTI_AGENT,
  };
}
