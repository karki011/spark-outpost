import type { RunCommand } from '../../setup/command.ts';

const CODESIGN_LIMIT_MS = 15_000;

export async function signingTeam(runCommand: RunCommand, program: string): Promise<string | null> {
  try {
    const { code, stderr } = await runCommand(
      '/usr/bin/codesign',
      ['-dv', program],
      CODESIGN_LIMIT_MS,
    );
    if (code !== 0) return null;
    return /^TeamIdentifier=([A-Z0-9]{10})$/m.exec(stderr)?.[1] ?? null;
  } catch {
    return null;
  }
}
