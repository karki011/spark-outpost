import './workflow-editor.css';
import './workflow-view.css';
import { BackIcon } from '../ui/icons.tsx';
import { LoadingBlob } from '../ui/loading/LoadingBlob.tsx';

export function WorkflowWait({ onBack }: { onBack: () => void }) {
  return (
    <section className="wf-editor wf-wait" aria-label="Opening the workflow">
      <header className="wf-bar">
        <button type="button" className="btn ghost sm" onClick={onBack}>
          <BackIcon />
          Workflows
        </button>
      </header>
      <LoadingBlob line="Opening the workflow…" className="wf-wait-blob" />
    </section>
  );
}

export function GraphWait() {
  return (
    <div className="wf-graph-wait" aria-hidden="true">
      <LoadingBlob size="sm" line="Drawing the steps…" />
    </div>
  );
}
