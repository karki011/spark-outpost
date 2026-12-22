export const FIND_COMMANDS = ['find', 'find-next', 'find-previous', 'find-selection'] as const;
export type FindCommand = (typeof FIND_COMMANDS)[number];

export function isFindCommand(command: string): command is FindCommand {
  return (FIND_COMMANDS as readonly string[]).includes(command);
}
