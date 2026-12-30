interface ProcessMemory {
  memory: { workingSetSize: number };
}

export function appMemoryBytes(metrics: readonly ProcessMemory[]): number {
  const kilobytes = metrics.reduce((total, metric) => total + metric.memory.workingSetSize, 0);
  return Math.round(kilobytes * 1024);
}
