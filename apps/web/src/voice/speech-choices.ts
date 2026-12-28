import type { Command, OpenTarget } from './commands.ts';
import type { ScreenChoice } from './speech-screen-model.ts';

export function choicesFor(command: Command): ScreenChoice[] {
  switch (command.intent) {
    case 'start_chat':
      return command.project.choices.map((entry) => ({ label: entry.value.name, detail: null }));
    case 'reply':
      return command.chat.choices.map((entry) => ({ label: entry.value.title, detail: null }));
    case 'open':
      return command.target.choices.map((entry) => targetChoice(entry.value));
    default:
      return [];
  }
}

export function targetChoice(target: OpenTarget): ScreenChoice {
  if (target.kind === 'chat') return { label: target.chat.title, detail: 'Chat' };
  return { label: target.ticket.key, detail: target.ticket.title };
}

export function pickedIndex(command: Command): number {
  if (command.intent === 'start_chat')
    return Math.max(
      0,
      command.project.choices.findIndex((entry) => entry.value === command.project.picked),
    );
  if (command.intent === 'reply')
    return Math.max(
      0,
      command.chat.choices.findIndex((entry) => entry.value === command.chat.picked),
    );
  if (command.intent === 'open')
    return Math.max(
      0,
      command.target.choices.findIndex((entry) => entry.value === command.target.picked),
    );
  return 0;
}
