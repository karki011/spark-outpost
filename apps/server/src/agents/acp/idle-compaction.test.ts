import { expect, it } from 'vitest';
import { claudeSessionMeta } from './agents.ts';
import { CLAUDE_DO_TOOLS } from './claude-tools.ts';
import { withClaudeSpark } from './spark-instructions.ts';

it('never lets the adapter compact an idle chat on its own, whatever the setting', () => {
  for (const compactIdleConversations of [true, false]) {
    const repo = withClaudeSpark(
      null,
      { displayName: 'Sam', personality: 'facts', agentInstructions: '', compactIdleConversations },
      true,
    );
    const meta = claudeSessionMeta(CLAUDE_DO_TOOLS, [], repo, true, true, []) as {
      claudeCode: { options: { env?: Record<string, string> } };
    };
    expect(meta.claudeCode.options.env).toEqual({
      CLAUDE_CODE_IDLE_COMPACT_MIN_TOKENS: String(Number.MAX_SAFE_INTEGER),
    });
  }
});
