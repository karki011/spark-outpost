import {
  directAppCommand,
  spokenAppTarget,
  quickCommand,
  directExport,
  terminalRequest,
  pilotAppName,
  pilotInstruction,
  pilotTaskApp,
  pilotTitleApps,
} from '@spark-outpost/contracts';
import type { SpeechLists } from './commands.ts';
import { words } from './fuzzy.ts';

function openTarget(task: string) {
  const target = spokenAppTarget(task);
  return target && pilotAppName(target.name);
}

function clean(text: string) {
  return text
    .trim()
    .replace(/ +/g, ' ')
    .replace(/^(?:(?:can|could|would) you )?(?:please,? )?/i, '');
}

function replacement(spoken: string) {
  const task = spoken.replace(/ instead[.!?]?$/i, '').replace(/[.!?]$/, '');
  return openTarget(task) || pilotAppName(task);
}

export function pilotIntent(
  text: string,
  chats: SpeechLists['chats'],
  previous?: string,
  busy = false,
) {
  const instruction = pilotInstruction(text) ?? text;
  if (terminalRequest(instruction))
    return (
      'Pilot mode, ' +
      (directExport(instruction) ? instruction.trim() : 'Unsupported Terminal export')
    );
  if (text.length > 180) return text;
  if (!busy && quickCommand(text)?.startsWith('window:')) return 'Pilot mode, ' + text.trim();
  const explicit = pilotInstruction(text);
  const task = clean(explicit ?? text);
  const parts = task.split(/[,.!? —-]+(?:no[, ]+)?(?:actually|instead|i meant)[,.! —-]+/i);
  if (parts.length === 2 && openTarget(parts[0]!)) {
    const target = replacement(parts[1]!);
    if (target) return 'Pilot mode, Open ' + target;
  }
  if (explicit !== null) return text;
  if (previous && openTarget(clean(previous))) {
    const correction =
      /^(?:(?:no[, ]+)?(?:actually|instead|i meant)[, ]+(.+)|(.+) instead[.!?]?)$/i.exec(task);
    const target = correction && replacement(correction[1] ?? correction[2]!);
    if (target) return 'Pilot mode, Open ' + target;
  }
  if (busy) return text;
  const target = spokenAppTarget(task);
  const app = target && pilotAppName(target.name);
  if (app) {
    if (
      /^open /i.test(task) &&
      !target.explicitApp &&
      chats.some((chat) => pilotAppName(words(chat.title).join(' ')) === app)
    )
      return text;
    return 'Pilot mode, Open ' + app;
  }
  if (
    directAppCommand(task) &&
    (target?.explicitApp || !chats.some((chat) => words(chat.title).join(' ') === target?.name))
  )
    return 'Pilot mode, ' + task;
  if (pilotTaskApp(task) || pilotTitleApps(task)) return 'Pilot mode, ' + task;
  return text;
}

export function directRequest(original: string, transcript: string) {
  const direct = directAppCommand(original) ?? directExport(pilotInstruction(original) ?? original);
  return (
    !!direct &&
    direct ===
      (directAppCommand(pilotInstruction(transcript) ?? '') ??
        directExport(pilotInstruction(transcript) ?? ''))
  );
}

export function previewTarget(partial: string, chats: SpeechLists['chats']) {
  return partial ? pilotTaskApp(pilotInstruction(pilotIntent(partial, chats)) ?? '') : null;
}
