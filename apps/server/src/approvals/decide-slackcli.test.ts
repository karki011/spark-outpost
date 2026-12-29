import { describe, expect, it } from 'vitest';
import { RECOMMENDED_RULES, userRules } from '../spark-rules/recommended.ts';
import { NO_SPARK_RULES, type SparkRuleSet } from '../spark-rules/resolve.ts';
import { slackcliDecision } from './slackcli-rules.ts';

const SEND = 'slackcli messages send --recipient-id=C1 --message=Hello';
const LOGIN = 'slackcli auth login-auto';
const READ = 'slackcli conversations unread --json';

function rules(permissions: Record<string, string[]>): SparkRuleSet {
  return userRules(JSON.stringify({ permissions }));
}

describe('slackcli rules', () => {
  it('lets reads through', () => {
    expect(slackcliDecision(READ, RECOMMENDED_RULES)).toBeNull();
    expect(slackcliDecision('ls -la', RECOMMENDED_RULES)).toBeNull();
    expect(slackcliDecision(null, RECOMMENDED_RULES)).toBeNull();
  });

  it('asks before a change in Slack and refuses a sign-in change by default', () => {
    expect(slackcliDecision(SEND, RECOMMENDED_RULES)).toMatchObject({
      verdict: 'ask',
      rule: 'Slackcli(write)',
    });
    expect(slackcliDecision(LOGIN, RECOMMENDED_RULES)).toMatchObject({
      verdict: 'reject',
      rule: 'Slackcli(auth)',
    });
  });

  it('leaves a send to the agent mode and asks for a sign-in change with no rules file', () => {
    expect(slackcliDecision(SEND, NO_SPARK_RULES)).toBeNull();
    expect(slackcliDecision(LOGIN, NO_SPARK_RULES)?.verdict).toBe('ask');
  });

  it('follows the user rules file', () => {
    const open = rules({ allow: ['Slackcli(write)'], ask: ['Slackcli(auth)'] });
    expect(slackcliDecision(SEND, open)).toBeNull();
    expect(slackcliDecision(LOGIN, open)).toMatchObject({ verdict: 'ask', rule: 'Slackcli(auth)' });
    const closed = rules({ deny: ['Slackcli(write)'] });
    expect(slackcliDecision(SEND, closed)).toMatchObject({ verdict: 'reject' });
  });

  it('names the company file when the company refuses', () => {
    const managed = { ...NO_SPARK_RULES, managed: rules({ deny: ['Slackcli(write)'] }).user };
    expect(slackcliDecision(SEND, managed)).toMatchObject({
      verdict: 'reject',
      reason: expect.stringContaining('managed-settings.json'),
    });
  });

  it('refuses the whole line when a read is chained with a sign-in change', () => {
    expect(slackcliDecision(`${READ} && ${LOGIN}`, RECOMMENDED_RULES)?.verdict).toBe('reject');
    expect(slackcliDecision(`${READ} | jq . && ${SEND}`, RECOMMENDED_RULES)?.verdict).toBe('ask');
  });
});
