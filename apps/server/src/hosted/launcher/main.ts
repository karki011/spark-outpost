import { checkDockerEngine, checkRunImage, prepareHomesRoot, runContainers } from './containers.ts';
import { dockerCli } from './docker.ts';
import { launcherServer } from './server.ts';
import { loadLauncherSettings } from './settings.ts';
import { removeStaleSocket, restrictSocket } from './socket-access.ts';

const PRIVATE_UMASK = 0o177;

function log(operation: string, id?: string): void {
  process.stdout.write(`${JSON.stringify(id ? { operation, run: id } : { operation })}\n`);
}

async function main(): Promise<void> {
  const settings = loadLauncherSettings(process.env);
  const docker = dockerCli();
  await checkDockerEngine(docker);
  await checkRunImage(docker, settings);
  await prepareHomesRoot(docker, settings);
  await removeStaleSocket(settings.socket);
  const { server, close } = launcherServer(settings.token, runContainers(settings, docker), log);
  const umask = process.umask(PRIVATE_UMASK);
  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(settings.socket, resolve);
    });
  } finally {
    process.umask(umask);
  }
  await restrictSocket(settings.socket, settings);
  log('listening');
  const stop = () => void close().then(() => process.exit(0));
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
}

main().catch((error: unknown) => {
  process.stderr.write(
    `${error instanceof Error ? error.message : 'The run launcher failed to start.'}\n`,
  );
  process.exit(1);
});
