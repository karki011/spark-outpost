import { useId, useRef, useState } from 'react';
import type { TeammateView } from '@spark-outpost/contracts';
import { openWorkflow } from '../crew-flows/workflow-route.ts';
import { SparkCheckDialog } from './SparkCheckDialog.tsx';
import { rememberWorkflowPlace } from './sparks-route.ts';

export function SparkCheckRow({ spark }: { spark: TeammateView }) {
  const hintId = useId();
  const openerRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const close = () => {
    setOpen(false);
    openerRef.current?.focus();
  };
  const created = (workflowId: string) => {
    setOpen(false);
    rememberWorkflowPlace({ workflowId, tab: 'when' });
    openWorkflow(workflowId);
  };
  return (
    <div className="spk-switch-row">
      <div>
        <b>On a schedule</b>
        <p className="spk-hint" id={hintId}>
          {spark.name} checks something at set times and speaks up only when it finds something.
        </p>
      </div>
      <button
        ref={openerRef}
        type="button"
        className="btn line sm"
        aria-describedby={hintId}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        Check on a schedule…
      </button>
      {open && <SparkCheckDialog spark={spark} onCreated={created} onClose={close} />}
    </div>
  );
}
