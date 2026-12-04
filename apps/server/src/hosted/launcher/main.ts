import { chmod, lstat, unlink } from 'node:fs/promises';
import { checkDockerEngine, runContainers } from './containers.ts';
import { dockerCli } from './docker.ts';
import { launcherServer } from './server.ts';
import { loadLauncherSettings } from './settings.ts';

const SOCKET_MODE = 0o666;

async function removeStaleSocket(path: string): Promise<void> {
  const found = await lstat(path).catch(() => null);
  if (!found) return;
  if (!found.isSocket())
    throw new Error('SPARK_LAUNCHER_SOCKET names something that is not a socket.');
  await unlink(path);
}

function log(operation: string, id?: string): void {
  process.stdout.write(`${JSON.stringify(id ? { operation, run: id } : { operation })}\n`);
}

async function main(): Promise<void> {
  const settings = loadLauncherSettings(process.env);
  const docker = dockerCli();
  await checkDockerEngine(docker);
  await removeStaleSocket(settings.socket);
  const server = launcherServer(settings.token, runContainers(settings, docker), log);
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(settings.socket, resolve);
  });
  await chmod(settings.socket, SOCKET_MODE);
  log('listening');
  const stop = () => server.close(() => process.exit(0));
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
}

main().catch((error: unknown) => {
  process.stderr.write(
    `${error instanceof Error ? error.message : 'The run launcher failed to start.'}\n`,
  );
  process.exit(1);
});
