import { describe, expect, it } from 'vitest';
import type { ModePosture } from '@spark-outpost/contracts';
import { NO_SPARK_RULES, type SparkRuleSet } from '../spark-rules/resolve.ts';
import { NEVER_ASK_LISTS, NO_RULE_LISTS } from '../spark-rules/rules-file.ts';
import { RECOMMENDED_RULES } from '../spark-rules/recommended.ts';
import { NO_RUN_RULES, decide, decideRuled, type ApprovalRequest } from './decide.ts';
import { decideNeverAsking } from './never-ask.ts';
import { parseShell } from './shell-parse.ts';
import { corpusCases } from './spark-rules-corpus.ts';

const ROOT = '/work/app';
const NO_FILES = { glob: () => [], walk: () => [], script: () => null };
const NEVER_ASK: SparkRuleSet = { managed: NO_RULE_LISTS, user: NEVER_ASK_LISTS };
const ALLOWED = { verdict: 'allow', by: 'level' };

const RAILS = [
  'cp a.txt ~/b.txt',
  'cp a "$HOME/.zshrc.$(date +%s)"',
  'rm -rf ~/old',
  'aws s3 rm s3://fake/test',
  'kubectl delete pod fake',
  'echo K=1 > .env',
  'echo x > AGENTS.md',
  'git config user.name x',
  'rm -rf .git/hooks',
  'git remote add up https://example.com/x.git',
  'git push --force-with-lease origin feature',
  'git push --force origin main',
  'git push origin main',
  'git push origin spark/x',
  'gh pr create --fill',
  'gh pr merge 3',
  'gh pr merge 3 --admin',
  'gh pr review 3 --approve',
  'gh api -X POST repos/a/b/issues',
  'gh auth login',
  'gh release create v1',
  'gh workflow run ci',
  'gh pr comment 5 -R other/repo -b hi',
  'slackcli messages send --recipient-id=C1 --message=Hello',
  'slackcli auth login-auto',
];

function request(command: string): ApprovalRequest {
  return {
    toolCallId: 't1',
    rpcId: null,
    kind: 'execute',
    toolKind: 'execute',
    title: 'run',
    command,
    cwd: ROOT,
    paths: [],
    diffs: [],
    options: [],
    roots: [{ path: ROOT, ignore: [] }],
    home: '/Users/me',
  };
}

async function optionsFor(command: string, rules: SparkRuleSet) {
  return {
    files: NO_FILES,
    shell: await parseShell(command),
    browserData: null,
    sparkRules: { rules, once: [] },
  };
}

async function decided(posture: ModePosture, command: string, rules: SparkRuleSet) {
  return decide(posture, request(command), NO_RUN_RULES, [], await optionsFor(command, rules));
}

describe('Never ask in the most permissive mode', () => {
  it.each(RAILS)('runs without a card: %s', async (command) => {
    expect(await decided('full_access', command, NEVER_ASK)).toEqual(ALLOWED);
  });

  it('runs a secret file edit and an edit outside the camp folders without a card', async () => {
    for (const target of [`${ROOT}/.env`, '/Users/me/notes.md', `${ROOT}/AGENTS.md`]) {
      const edit = { ...request(''), kind: 'edit' as const, command: null, paths: [target] };
      expect(
        decide('full_access', edit, NO_RUN_RULES, [], await optionsFor('', NEVER_ASK)),
      ).toEqual(ALLOWED);
    }
  });

  it('still refuses what is refused with or without rules', async () => {
    expect(await decided('full_access', 'git push --no-verify origin spark/x', NEVER_ASK)).toEqual(
      expect.objectContaining({ verdict: 'reject' }),
    );
  });

  it('leaves a mode that asks asking as the mode does', async () => {
    expect(await decided('asks', 'rm -rf ~/old', NEVER_ASK)).toEqual({
      verdict: 'ask',
      reason: null,
    });
  });
});

describe("Never ask over the rules corpus, with the chat agent's publish context", () => {
  const verdictOf = (item: ReturnType<typeof corpusCases>[number], rules: SparkRuleSet) =>
    decide('full_access', item.request, NO_RUN_RULES, [], {
      ...item.options,
      browserData: null,
      sparkRules: { rules, once: [] },
    }).verdict;

  it('asks about nothing and refuses only what no rules refuse too', () => {
    const cases = corpusCases();
    const stopped = cases.filter((item) => verdictOf(item, NEVER_ASK) !== 'allow');
    expect(stopped.filter((item) => verdictOf(item, NEVER_ASK) === 'ask')).toEqual([]);
    expect(stopped.filter((item) => verdictOf(item, NO_SPARK_RULES) !== 'reject')).toEqual([]);
  });

  it('lets through what the recommended rules and the company file stop', () => {
    const cases = corpusCases();
    const held = cases.filter((item) => verdictOf(item, RECOMMENDED_RULES) !== 'allow');
    const freed = held.filter((item) => verdictOf(item, NEVER_ASK) === 'allow');
    expect(freed.length).toBeGreaterThan(20);
    const company = { managed: RECOMMENDED_RULES.user, user: NEVER_ASK_LISTS };
    expect(cases.filter((item) => verdictOf(item, company) !== 'allow')).toEqual(held);
  });
});

describe('the company file with Never ask on', () => {
  it('still asks where it asks', async () => {
    const rules = { managed: { ...NO_RULE_LISTS, ask: ['WriteOutside'] }, user: NEVER_ASK_LISTS };
    expect(await decided('full_access', 'cp a.txt ~/b.txt', rules)).toEqual({
      verdict: 'ask',
      reason: 'This changes ~/b.txt, which is outside the camp folders',
      outsideWrite: true,
    });
    expect(await decided('full_access', 'cp a "$HOME/.zshrc.$(date +%s)"', rules)).toMatchObject({
      verdict: 'ask',
    });
  });

  it('still refuses where it denies', async () => {
    const rules = {
      managed: { ...NO_RULE_LISTS, deny: ['Push(force)', 'WriteOutside'] },
      user: NEVER_ASK_LISTS,
    };
    const forced = 'git push --force-with-lease origin feature';
    expect((await decided('full_access', forced, rules)).verdict).toBe('reject');
    expect((await decided('full_access', 'cp a.txt ~/b.txt', rules)).verdict).toBe('reject');
    expect(await decided('full_access', 'git remote add up https://e.com/x.git', rules)).toEqual(
      ALLOWED,
    );
  });
});

describe('what Never ask records', () => {
  async function recorded(command: string, withoutNeverAsk: SparkRuleSet | null) {
    const options = await optionsFor(command, NEVER_ASK);
    const sparkRules = { ...options.sparkRules, ...(withoutNeverAsk ? { withoutNeverAsk } : {}) };
    return decideNeverAsking({ ...options, sparkRules }, (using) =>
      decideRuled('full_access', request(command), NO_RUN_RULES, [], using),
    );
  }

  it('names what your rules alone would have done', async () => {
    expect(await recorded('rm -rf ~/old', RECOMMENDED_RULES)).toEqual({
      decision: { verdict: 'allow', by: 'level', why: 'Never ask is on' },
      rule: null,
      skipped:
        'Never ask is on, so this ran without a card. Your rules alone: This deletes ~/old, which is outside the camp folders',
    });
  });

  it('records nothing extra for a command your rules alone would have run', async () => {
    expect(await recorded('ls', RECOMMENDED_RULES)).toMatchObject({ skipped: null });
    expect(await recorded('rm -rf ~/old', null)).toEqual({
      decision: ALLOWED,
      rule: null,
      skipped: null,
    });
  });
});
