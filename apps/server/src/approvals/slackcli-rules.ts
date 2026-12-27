import { floorRuling, floorEffect, type SparkRuleSet } from '../spark-rules/resolve.ts';
import type { FloorRuleId } from '../spark-rules/rule-ids.ts';
import type { ApprovalRequest, Decision } from './decide.ts';
import type { FileLister } from './file-lister.ts';
import { railsWith } from './floor-rules.ts';
import { alwaysAsk } from './rails.ts';
import type { ShellView } from './shell-view.ts';
import { managedRuleReason } from './gh-rules.ts';
import { slackcliUses, type SlackcliUse } from './slackcli-commands.ts';
import { secretSendReason } from './taint.ts';

const RULE_OF: Readonly<Record<Exclude<SlackcliUse, 'read'>, FloorRuleId>> = {
  write: 'Slackcli(write)',
  sign_in: 'Slackcli(auth)',
};

const SUBJECT: Readonly<Record<FloorRuleId, string>> = {
  'Slackcli(write)': 'Sending, editing, deleting or reacting in Slack with slackcli',
  'Slackcli(auth)': 'Changing the slackcli sign-in or updating slackcli',
} as Record<FloorRuleId, string>;

export const SLACKCLI_WRITE_ASK_REASON =
  'This changes something in Slack as the user (a message, reaction, draft, saved item, canvas or membership), so Spark asks first';
export const SLACKCLI_AUTH_ASK_REASON =
  'This changes which Slack account slackcli uses, or updates slackcli itself, so Spark asks first';
export const SLACKCLI_AUTH_REFUSED_REASON =
  'Agents do not change the slackcli sign-in or update slackcli: Spark rules refuse it (Slackcli(auth) in Settings → Privacy & security → Spark rules). Tell the user to run it themselves in Terminal';
export const SLACKCLI_WRITE_REFUSED_REASON =
  'Changing anything in Slack with slackcli is refused by Spark rules (Slackcli(write) in Settings → Privacy & security → Spark rules). Reading is still allowed; tell the user what you would have sent';

const ASK_REASON: Readonly<Record<string, string>> = {
  'Slackcli(write)': SLACKCLI_WRITE_ASK_REASON,
  'Slackcli(auth)': SLACKCLI_AUTH_ASK_REASON,
};
const REFUSED_REASON: Readonly<Record<string, string>> = {
  'Slackcli(write)': SLACKCLI_WRITE_REFUSED_REASON,
  'Slackcli(auth)': SLACKCLI_AUTH_REFUSED_REASON,
};

function rulesUsed(command: string): FloorRuleId[] {
  const uses = new Set(slackcliUses(command));
  return (['sign_in', 'write'] as const).filter((use) => uses.has(use)).map((use) => RULE_OF[use]);
}

function refusal(rules: SparkRuleSet, rule: FloorRuleId): Decision {
  const managed = floorRuling(rules, rule)?.tier === 'managed';
  const reason = managed ? managedRuleReason(SUBJECT[rule]!, rule) : REFUSED_REASON[rule]!;
  return { verdict: 'reject', reason, rule };
}

export function slackcliDecision(
  command: string | null | undefined,
  rules: SparkRuleSet,
): Decision | null {
  if (!command) return null;
  const used = rulesUsed(command);
  const refused = used.find((rule) => floorEffect(rules, rule) === 'deny');
  if (refused) return refusal(rules, refused);
  const asked = used.find((rule) => floorEffect(rules, rule) === 'ask');
  return asked ? { verdict: 'ask', reason: ASK_REASON[asked]!, rule: asked } : null;
}

export function slackAsked(
  slack: Decision,
  secretFiles: string[] | null,
  request: ApprovalRequest,
  files: FileLister,
  view: ShellView | null,
  rules: SparkRuleSet,
): Decision {
  const denied = alwaysAsk(request, files, view, railsWith(rules, 'deny'));
  if (denied) return { verdict: 'reject', reason: denied.reason, rule: denied.rule };
  if (!secretFiles || slack.verdict !== 'ask') return slack;
  return { ...slack, reason: secretSendReason(secretFiles), secretSend: secretFiles };
}
