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
        ),
      ).toMatchObject({
        verdict: 'ask',
        destroy: ['Kubernetes · context qa · namespace lab · pod fake'],
      });
    }
  });
  it('respects an allow or deny setting', () => {
    const command = 'terraform destroy';
    expect(destroyDecision(command, userRules('{"permissions":{"allow":["Destroy"]}}'))).toBeNull();
    expect(
      destroyDecision(command, userRules('{"permissions":{"deny":["Destroy"]}}')),
    ).toMatchObject({ verdict: 'reject' });
  });
});
