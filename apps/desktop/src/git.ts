import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);

export type GitRunner = (file: string, args: string[]) => Promise<{ stdout: string }>;

export async function detectGit(runner: GitRunner = run): Promise<string | null> {
  try {
    const { stdout } = await runner('git', ['--version']);
    return stdout.trim() || null;
  } catch {
    return null;
  }
}

const MAC_INSTALL =
  'Install Apple’s command line tools by running this in Terminal:\n\n  xcode-select --install';
const WINDOWS_INSTALL =
  'Install Git for Windows from https://git-scm.com/download/win, or run this in PowerShell:\n\n  winget install --id Git.Git -e';

export function gitMissing(platform: NodeJS.Platform = process.platform) {
  const install = platform === 'win32' ? WINDOWS_INSTALL : MAC_INSTALL;
  return {
    title: 'Git is not installed',
    message: 'Spark Outpost needs Git for code scans, task copies and shipping changes.',
    detail: `${install}\n\nThen reopen Spark Outpost. Chats keep working without Git.`,
  };
}
