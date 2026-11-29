import type { RemoteSpark, RemoteSparkPhase } from '@spark-outpost/contracts';

interface RemoteSparkReport {
  status: 'online' | 'offline';
  needsYou: number;
}

export type RemoteSparkState = Pick<RemoteSpark, 'status' | 'needsYou'>;

interface RemoteSparkStatuses {
  report(id: string, report: RemoteSparkReport): void;
  phase(id: string, phase: RemoteSparkPhase | null): void;
  drop(id: string): void;
  clear(): void;
  of(id: string, paired: boolean): RemoteSparkState;
}

export function remoteSparkStatuses(): RemoteSparkStatuses {
  const reports = new Map<string, RemoteSparkReport>();
  const phases = new Map<string, RemoteSparkPhase>();
  return {
    report: (id, report) => {
      reports.set(id, { status: report.status, needsYou: report.needsYou });
    },
    phase: (id, phase) => {
      if (phase === null) phases.delete(id);
      else phases.set(id, phase);
    },
    drop: (id) => {
      reports.delete(id);
      phases.delete(id);
    },
    clear: () => {
      reports.clear();
      phases.clear();
    },
    of: (id, paired) => {
      if (!paired) return { status: phases.get(id) ?? 'not-paired', needsYou: 0 };
      const report = reports.get(id);
      if (!report) return { status: 'checking', needsYou: 0 };
      return { status: report.status, needsYou: report.status === 'online' ? report.needsYou : 0 };
    },
  };
}
