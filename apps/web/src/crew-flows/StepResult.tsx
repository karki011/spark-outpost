import type { StepRefusal } from '@spark-outpost/contracts';

interface StepResultProps {
  step: {
    notChecked?: readonly string[] | undefined;
    refused?: readonly StepRefusal[] | undefined;
  };
}

export function StepResult({ step }: StepResultProps) {
  const notChecked = step.notChecked ?? [];
  const refused = step.refused ?? [];
  if (notChecked.length === 0 && refused.length === 0) return null;
  return (
    <dl className="wf-run-facts wf-run-result">
      {notChecked.length > 0 && (
        <>
          <dt>Not checked</dt>
          <dd>{notChecked.join('; ')}</dd>
        </>
      )}
      {refused.length > 0 && (
        <>
          <dt>Refused by Spark</dt>
          <dd>
            <ul className="wf-run-refused">
              {refused.map((item, index) => (
                <li key={index}>
                  <b>{item.what}</b>: {item.reason}
                </li>
              ))}
            </ul>
          </dd>
        </>
      )}
    </dl>
  );
}
