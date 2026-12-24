import { describe, expect, it } from 'vitest';
import { commandRequest } from '../../test/approval-support.ts';
import { NO_SPARK_RULES } from '../spark-rules/resolve.ts';
import { userRules } from '../spark-rules/recommended.ts';
import { decide, NO_RUN_RULES } from './decide.ts';
import { destroyDecision } from './destroy.ts';

describe('Destroy', () => {
  it.each([
    'aws --profile test ec2 delete-volume --volume-id v',
    'aws s3 rm s3://fake/test',
    'kubectl delete pod fake --dry-run=none',
    'terraform -chdir=demo destroy',
    'tofu apply -destroy',
    'az group delete --name test',
    'gcloud compute instances delete fake',
    'helm uninstall demo',
    'bash -lc "kubectl delete pods --all"',
  ])('holds %s', (command) => {
    expect(destroyDecision(command, NO_SPARK_RULES)).toMatchObject({
      verdict: 'ask',
      rule: 'Destroy',
    });
  });
  it.each([
    'kubectl get pods',
    'kubectl get pod delete',
    'kubectl delete pod fake --dry-run=client',
    'kubectl delete pod fake --dry-run=server',
    'aws ec2 delete-volume --dry-run',
    'aws s3 ls',
    'aws s3 rm s3://bucket/key --dryrun',
    'aws s3 rm --dryrun s3://bucket/key',
    'helm list',
    'terraform plan -destroy',
    'terraform show',
    'terraform destroy --dry-run',
    'echo kubectl delete pod foo',
  ])('skips %s', (command) => {
    expect(destroyDecision(command, NO_SPARK_RULES)).toBeNull();
  });
  it('shows context, namespace and target even with an allowlist and repeated decisions', () => {
    const command = 'kubectl get pods && /fixture/kubectl --context qa -n lab delete pod fake';
    for (const posture of ['full_access', 'asks', 'auto', 'edits', 'denies'] as const) {
      expect(
        decide(
          posture,
          commandRequest('/repo', command),
          { ...NO_RUN_RULES, allow: [{ kind: 'execute', command }] },
          [command],
          { files: { glob: () => [], walk: () => [], script: () => null } },
        ),
      ).toMatchObject({
        verdict: 'ask',
        destroy: ['Kubernetes · context qa · namespace lab · pod fake'],
      });
    }
  });
  it.each(['--namespace lab', '--namespace=lab', '-nlab', '-n=lab'])(
    'uses %s for the namespace',
    (flag) => {
      expect(
        destroyDecision('kubectl delete pod fake --context qa ' + flag, NO_SPARK_RULES),
      ).toMatchObject({ destroy: ['Kubernetes · context qa · namespace lab · pod fake'] });
    },
  );
  it.each([
    'git push --force-with-lease origin topic',
    'git config core.hooksPath ./hooks',
    'echo hi > AGENTS.md',
  ])('requires a separate decision for %s', (other) => {
    const command = other + ' && kubectl delete pod fake';
    expect(decide('full_access', commandRequest('/repo', command), NO_RUN_RULES, [])).toMatchObject(
      { verdict: 'reject' },
    );
  });
  it.each(['raw', 'wrapped'])(
    'separates a %s config write with only Destroy set to ask',
    (style) => {
      const raw =
        'git -C /tmp/main config core.hooksPath ./fixture && /tmp/session/kubectl --context qa --namespace lab delete pod fake';
      const command = style === 'wrapped' ? "/bin/zsh -lc '" + raw + "'" : raw;
      expect(
        decide('full_access', commandRequest('/tmp/session', command), NO_RUN_RULES, [], {
          files: { glob: () => [], walk: () => [], script: () => null },
          sparkRules: { rules: userRules('{"permissions":{"ask":["Destroy"]}}'), once: [] },
        }),
      ).toMatchObject({
        verdict: 'reject',
        reason: 'Run cloud deletes separately from other protected actions.',
      });
    },
  );
  it.each(['ask', 'deny'])('keeps a protected secret read separate under %s', (effect) => {
    const request = commandRequest('/repo', 'cat private.txt && kubectl delete pod fake');
    request.roots = [{ path: '/repo', ignore: ['private.txt'] }];
    const rules = userRules(JSON.stringify({ permissions: { [effect]: ['SecretFile(read)'] } }));
    expect(
      decide('full_access', request, NO_RUN_RULES, [], { sparkRules: { rules, once: [] } }),
    ).toMatchObject({ verdict: 'reject' });
  });
  it('respects an allow or deny setting', () => {
    const command = 'terraform destroy';
    expect(destroyDecision(command, userRules('{"permissions":{"allow":["Destroy"]}}'))).toBeNull();
    expect(
      destroyDecision(command, userRules('{"permissions":{"deny":["Destroy"]}}')),
    ).toMatchObject({ verdict: 'reject' });
  });
});
