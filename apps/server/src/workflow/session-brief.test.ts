import { describe, expect, it } from 'vitest';
import {
  CHAT_SUMMARY_HEADING,
  HISTORY_TOOL_NOTE,
  SESSION_HANDOFF_HEADING,
  chatSummaryPrompt,
  sessionHandoffPrompt,
} from './session-brief.ts';

const history = Array.from({ length: 10 }, (_, index) => ({
  role: index % 2 === 0 ? ('user' as const) : ('assistant' as const),
  content: `message ${index}`,
}));

describe('sessionHandoffPrompt', () => {
  const text = sessionHandoffPrompt({
    reason: "couldn't resume",
    goal: 'Add CSV export to Analytics',
    history,
    agreedPlan: '## Agreed plan\n1. Add the route\n2. Add the button',
    subtasks: ['P2 · API: running, check not run'],
    changes: [{ path: 'src/export.ts', additions: 40, deletions: 2 }],
    openIssues: ['Failing checks:\npnpm test: 1 failed'],
    totals: '4 turns, 9 runs, 120000 tokens, $1.84 so far.',
    identifiers: '## Exact identifiers\n- Pull requests and issues: `#41`',
  });

  it('carries the goal, plan, open subtasks, files, last check output and chat totals', () => {
    expect(text.startsWith(SESSION_HANDOFF_HEADING)).toBe(true);
    expect(text).toContain("was replaced (couldn't resume)");
    expect(text).toContain(HISTORY_TOOL_NOTE);
    expect(text).toContain('## Goal\nAdd CSV export to Analytics');
    expect(text).toContain('## Agreed plan\n1. Add the route');
    expect(text).toContain('## Open subtasks\n- P2 · API: running, check not run');
    expect(text).toContain('## Files changed\n- src/export.ts (+40 -2)');
    expect(text).toContain('## Last check output\nFailing checks:\npnpm test: 1 failed');
    expect(text).toContain('## Chat totals\n4 turns, 9 runs');
    expect(text.endsWith('## Exact identifiers\n- Pull requests and issues: `#41`')).toBe(true);
  });

  it('keeps the last three exchanges verbatim and nothing older', () => {
    expect(text).toContain('User: message 4');
    expect(text).toContain('Assistant: message 9');
    expect(text).not.toContain('message 3');
  });

  it('says so when there is nothing to report', () => {
    const empty = sessionHandoffPrompt({
      reason: 'idle',
      goal: '',
      history: [],
      agreedPlan: null,
      subtasks: [],
      changes: [],
      openIssues: [],
      totals: null,
      identifiers: '',
    });
    expect(empty).toContain('No request recorded.');
    expect(empty).toContain('## Files changed\nNone.');
    expect(empty).toContain('No failing checks or open review findings recorded.');
    expect(empty).toContain('No earlier messages.');
    expect(empty).not.toContain('## Open subtasks');
    expect(empty).not.toContain('## Chat totals');
    expect(empty).not.toContain('## Exact identifiers');
  });
});

describe('the compacted chat summary', () => {
  const chat = {
    history: Array.from({ length: 40 }, (_, index) => ({
      role: index % 2 === 0 ? ('user' as const) : ('assistant' as const),
      content: index % 2 === 0 ? `request ${index / 2}` : `reply ${(index - 1) / 2}`,
    })),
    requests: Array.from({ length: 20 }, (_, index) => ({
      content: `request ${index}`,
      sentOn: '2026-11-17',
    })),
    liveState: '## Live state, checked by Spark at 2026-11-18 09:00 UTC\n- Branch: spark/cents',
    agreedPlan: '## Agreed plan\n- Cents everywhere',
    changes: [{ path: 'src/parse.ts', additions: 12, deletions: 3 }],
    patch: '--- a/src/parse.ts\n+++ b/src/parse.ts\n+const cents = 1;',
    openIssues: ['Review findings still open:\n- [bug] rounding drops a cent'],
    identifiers: '## Exact identifiers\n- Commits: `56cf70b5`',
  };

  it('keeps the goal, live state, dated requests, the plan, recent turns, diff and open issues', () => {
    const text = chatSummaryPrompt(chat);
    expect(text.startsWith(CHAT_SUMMARY_HEADING)).toBe(true);
    expect(text).toContain(HISTORY_TOOL_NOTE);
    expect(text).toContain('## Goal and scope\nrequest 0');
    expect(text).toContain('## Live state, checked by Spark at 2026-11-18 09:00 UTC');
    expect(text).toContain("## Your decisions and requests\nThe user's own words");
    expect(text).toContain('1. 2026-11-17: request 0');
    expect(text).toContain('20. 2026-11-17: request 19');
    expect(text).toContain('## Loose ends: uncommitted changes\n- src/parse.ts (+12 -3)');
    expect(text).toContain('## Agreed plan\n- Cents everywhere');
    expect(text).toContain('## Recent turns, verbatim');
    expect(text).toContain('Assistant: reply 19');
    expect(text).not.toContain('User: request 2\n');
    expect(text).toContain('- src/parse.ts (+12 -3)');
    expect(text).toContain('+const cents = 1;');
    expect(text).toContain('[bug] rounding drops a cent');
    expect(text).not.toContain('## Acceptance');
    expect(text).not.toContain('## Rules');
    expect(text.endsWith('## Exact identifiers\n- Commits: `56cf70b5`')).toBe(true);
  });

  it('keeps a bounded earlier handoff separate from live state', () => {
    const priorSummary = 'Prior decision: retain cents.\n' + 'x'.repeat(100_000);
    const text = chatSummaryPrompt({ ...chat, priorSummary });
    expect(text).toContain(
      '## Earlier handoff (historical context only)\n> Prior decision: retain cents.',
    );
    expect(text).toContain('[cut at 24000 characters]');
    expect(text).toContain('## Live state, checked by Spark at 2026-11-18 09:00 UTC');
    expect(text.length).toBeLessThan(30_000);
  });

  it('lists only the latest requests of a very long chat and leaves out empty parts', () => {
    const history = Array.from({ length: 35 }, (_, index) => ({
      role: 'user' as const,
      content: `ask ${index}`,
    }));
    const text = chatSummaryPrompt({
      history,
      requests: history.map((turn) => ({ content: turn.content, sentOn: '2026-11-18' })),
      liveState: '',
      agreedPlan: null,
      changes: [],
      patch: '',
      openIssues: [],
      identifiers: '',
    });
    expect(text).toContain('(5 earlier requests not listed)');
    expect(text).toContain('6. 2026-11-18: ask 5');
    expect(text).not.toContain('1. 2026-11-18: ask 0');
    expect(text).not.toContain('Live state');
    expect(text).not.toContain('## Current diff');
    expect(text).not.toContain('## Open issues');
    expect(text).not.toContain('## Exact identifiers');
  });
});
