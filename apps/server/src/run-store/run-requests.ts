import type { WorkerMessage } from '../persistence/worker-messages.ts';
export interface RunRequests {
  isCancelRequested(runId: string): Promise<boolean>;
  onSignal(runId: string, listener: () => void): () => void;
  requestedMode(runId: string): Promise<string | null>;
  requestedTaskActions(runId: string): Promise<{ stops: string[]; messages: string[] }>;
  claimWorkerMessage(runId: string, id: string): Promise<WorkerMessage | null>;
  finishWorkerMessage(id: string, accepted: boolean): Promise<void>;
  clearTaskStop(runId: string, taskId: string): Promise<void>;
  keepTaskOutputFile(runId: string, taskId: string, path: string): Promise<void>;
}
