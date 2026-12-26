import type { Command } from './commands.ts';

export function isScreenRequest(command: Command, transcript: string) {
  return (
    command.intent === 'none' &&
    /\b(?:my screen|this window|the screen|on screen|this chart|this error|this fail(?:ed)?|longest bar)\b|^(?:please )?(?:click|tap|press) /i.test(
      transcript,
    )
  );
}
