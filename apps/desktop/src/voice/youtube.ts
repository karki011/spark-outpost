import { execFile } from 'node:child_process';
import type { PilotSearch } from '@spark-outpost/contracts';

export function selectVideo(
  path: string,
  search: PilotSearch,
  position: number,
  signal: AbortSignal,
) {
  return new Promise<string | null>((resolve, reject) => {
    const child = execFile(
      path,
      ['--youtube'],
      { timeout: 6000, maxBuffer: 128, signal },
      (error, out) => {
        if (error) return reject(error);
        const id = out.trim();
        resolve(/^[A-Za-z0-9_-]{11}$/.test(id) ? id : null);
      },
    );
    child.stdin?.on('error', reject);
    child.stdin?.end(JSON.stringify({ ...search, position }) + '\n');
  });
}
