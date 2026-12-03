export interface RunRequests {
  isCancelRequested(runId: string): Promise<boolean>;
  onSignal(runId: string, listener: () => void): () => void;
  requestedMode(runId: string): Promise<string | null>;
  requestedTaskStops(runId: string): Promise<string[]>;
  clearTaskStop(runId: string, taskId: string): Promise<void>;
  keepTaskOutputFile(runId: string, taskId: string, path: string): Promise<void>;
}
