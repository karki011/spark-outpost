import type { BackgroundTask, BackgroundWait } from '@spark-outpost/contracts';

function listedIn(name: string, task: BackgroundTask): boolean {
  const bare = name.replace(/…$/, '').trim();
  if (bare === '') return false;
  const command = task.command ?? '';
  return task.title.startsWith(bare) || command.startsWith(bare) || bare.startsWith(task.title);
}

export function backgroundNote(
  background: BackgroundWait,
  tasks: readonly BackgroundTask[],
): BackgroundWait | null {
  const names = background.names.filter((name) => !tasks.some((task) => listedIn(name, task)));
  const running = tasks.filter((task) => task.state === 'running').length;
  const coveredByList =
    tasks.length > 0 &&
    background.agents === 0 &&
    background.wakesAt === undefined &&
    background.tasks <= running &&
    names.length === 0;
  return coveredByList ? null : { ...background, names };
}
