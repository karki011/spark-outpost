import { floorEffect, floorRuling, type SparkRuleSet } from '../spark-rules/resolve.ts';
import { argumentWords, commandTree } from './command-tree.ts';
import { programName } from './commands.ts';
import { railsWith } from './floor-rules.ts';
import { alwaysAsk, type OutsideWriteAsks } from './rails.ts';
import type { FileLister } from './file-lister.ts';
import type { ShellView } from './shell-view.ts';
import type { ApprovalRequest, Decision } from './decide.ts';
import { managedRuleReason } from './gh-rules.ts';
import { withoutDataHeredocs } from './inline-code.ts';

const CLOUD = ['aws', 'kubectl', 'terraform', 'tofu', 'gcloud', 'az', 'helm'];
export const DESTRUCTIVE_ASK_RULES = [
  ...[
    '*aws*delete*',
    '*aws*terminate*',
    '*aws*deregister*',
    '*aws*remove*',
    '*aws*s3*rm*',
    '*aws*s3*rb*',
    '*kubectl*delete*',
    '*terraform*destroy*',
    '*tofu*destroy*',
    '*gcloud*delete*',
    '*az*delete*',
    '*helm*uninstall*',
    '*helm*delete*',
  ].map((pattern) => 'Bash(' + pattern + ')'),
  ...['clean', 'restore', 'checkout', 'reset', 'stash'].map((verb) => 'Bash(*git*' + verb + '*)'),
];

const VALUE = new Set([
  '--context',
  '--namespace',
  '-n',
  '--kubeconfig',
  '--server',
  '--cluster',
  '--user',
  '--as',
  '--as-group',
  '--token',
  '--profile',
  '--region',
  '--output',
  '--endpoint-url',
  '--project',
  '--subscription',
  '--configuration',
  '--zone',
  '--account',
  '--request-timeout',
  '--certificate-authority',
  '--client-key',
  '--client-certificate',
  '--log-level',
  '--color',
  '--cli-connect-timeout',
  '--cli-read-timeout',
  '--ca-bundle',
  '--kube-context',
  '-s',
  '-l',
  '--selector',
  '-o',
  '--format',
  '--verbosity',
  '-v',
]);

function positional(args: string[]) {
  const result: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (VALUE.has(arg)) i++;
    else if (!arg.startsWith('-')) result.push(arg);
  }
  return result;
}

function flag(args: string[], ...names: string[]): string | null {
  let result = null;
  for (const [i, arg] of args.entries()) {
    for (const name of names) {
      if (arg === name) {
        result = args[i + 1] ?? null;
        break;
      }
      if (arg.startsWith(name + '=')) {
        result = arg.slice(name.length + 1);
        break;
      }
      if (name === '-n' && /^-n[^-]/.test(arg)) result = arg.slice(2);
    }
  }
  return result;
}

function target(program: string, args: string[]): string | null {
  const words = positional(args);
  const options = args.includes('--') ? args.slice(0, args.indexOf('--')) : args;
  const dry = options.filter((v) => v === '--dry-run' || v.startsWith('--dry-run=')).at(-1);
  const noDry = options.includes('--no-dry-run');
  if (
    !noDry &&
    (dry === '--dry-run' ||
      (program === 'aws' && words[0] === 's3' && options.includes('--dryrun')) ||
      (program === 'kubectl' && (dry === '--dry-run=client' || dry === '--dry-run=server')))
  )
    return null;
  if (program === 'kubectl' && words[0] === 'delete') {
    const context = flag(args, '--context') ?? 'current (unspecified)';
    const namespace =
      args.includes('-A') || args.includes('--all-namespaces')
        ? 'all'
        : (flag(args, '--namespace', '-n') ?? 'current (unspecified)');
    return (
      'Kubernetes · context ' +
      context +
      ' · namespace ' +
      namespace +
      ' · ' +
      (words.slice(1).join(' ') || 'see command')
    );
  }
  if (program === 'aws' && /^(delete-|terminate-|deregister-|remove-)/.test(words[1] ?? ''))
    return 'AWS · ' + words.join(' ');
  if (program === 'aws' && words[0] === 's3' && ['rm', 'rb'].includes(words[1] ?? ''))
    return 'AWS · ' + words.join(' ');
  if (
    (program === 'terraform' || program === 'tofu') &&
    (words[0] === 'destroy' || (words[0] === 'apply' && args.includes('-destroy')))
  )
    return program + ' · ' + args.join(' ');
  if (program === 'helm' && ['delete', 'uninstall'].includes(words[0] ?? ''))
    return 'Helm · ' + words.join(' ');
  if (
    (program === 'gcloud' || program === 'az') &&
    words.includes('delete') &&
    !words
      .slice(0, words.indexOf('delete'))
      .some((v) => ['get', 'show', 'list', 'describe'].includes(v))
  )
    return program + ' · ' + words.join(' ');
  return null;
}

export function destroyDecision(command: string | null, rules: SparkRuleSet): Decision | null {
  if (!command || !/(delete|destroy|terminate|deregister|remove|uninstall|s3)/i.test(command))
    return null;
  const effect = floorEffect(rules, 'Destroy');
  if (effect !== 'ask' && effect !== 'deny') return null;
  const tree = commandTree(withoutDataHeredocs(command));
  const destroy = tree.commands.flatMap((program) => {
    const name = programName(program)
      .toLowerCase()
      .replace(/\.exe$/, '');
    return CLOUD.includes(name) ? (target(name, argumentWords(tree, program).slice(1)) ?? []) : [];
  });
  if (!destroy.length) return null;
  if (effect === 'deny') {
    const reason =
      floorRuling(rules, 'Destroy')?.tier === 'managed'
        ? managedRuleReason('Deleting cloud resources', 'Destroy')
        : 'Spark rules refuse cloud deletes (Destroy)';
    return { verdict: 'reject', reason, rule: 'Destroy' };
  }
  return { verdict: 'ask', reason: 'Spark cannot undo this deletion', rule: 'Destroy', destroy };
}

export function guardDestroy(
  decision: Decision,
  conflicting: boolean,
  request: ApprovalRequest,
  files: FileLister,
  view: ShellView | null,
  rules: SparkRuleSet,
  writes: OutsideWriteAsks = 'all',
): Decision {
  const protectedRead = (effect: 'ask' | 'deny') =>
    floorEffect(rules, 'SecretFile(read)') === effect &&
    alwaysAsk(request, files, view, (id) => id === 'SecretFile(read)', 'all', true);
  const denied = alwaysAsk(request, files, view, railsWith(rules, 'deny')) || protectedRead('deny');
  if (denied) return { verdict: 'reject', reason: denied.reason, rule: denied.rule };
  if (
    conflicting ||
    protectedRead('ask') ||
    alwaysAsk(request, files, view, railsWith(rules, 'ask'), writes)
  )
    return {
      verdict: 'reject',
      reason: 'Run cloud deletes separately from other protected actions.',
      rule: 'Destroy',
    };
  return decision;
}
