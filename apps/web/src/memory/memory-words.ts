import {
  MEMORY_LINE_MAX_LENGTH,
  type MemoryCommandRejection,
  type MemoryDestination,
  type MemoryLineProblem,
  type MemoryReason,
  type ParsedMemoryCommand,
} from '@spark-outpost/contracts';

export const SECRET_LINE = 'Remove sensitive information before saving.';
export const ABOUT_ME_FULL = 'About me is full, so this wasn’t saved.';
export const FORGOTTEN_LINE =
  'You removed this from About me before, so it wasn’t saved. Add it back in Memory.';
export const SPARK_GONE = 'That Spark no longer exists, so nothing was saved.';
export const CAMP_GONE = 'That camp no longer exists, so nothing was saved.';

const PROBLEMS: Record<MemoryLineProblem, string> = {
  empty: 'Say what to remember.',
  too_long: `That is over ${MEMORY_LINE_MAX_LENGTH} characters. Shorten it and save again.`,
  multiline: 'Keep it to one line.',
  heading: 'A line can’t start with #.',
  hidden: 'That line has characters that can’t be seen. Type it again and save.',
};

export function lineProblemWords(reason: MemoryReason | null): string {
  const aboutTarget = reason === 'renamed' || reason === 'missing' || reason === 'no_camp';
  return reason === null || aboutTarget ? 'That line can’t be saved.' : PROBLEMS[reason];
}

const REJECTIONS: Record<MemoryCommandRejection, string> = {
  unknown_name: 'No Spark has that name, so nothing was saved.',
  several_names: 'A line is saved for one Spark at a time, so nothing was saved.',
  mixed:
    'Nothing was saved: this asks for something else too. Send the line to remember on its own.',
  multiline: 'Nothing was saved: a line to remember is one line.',
  no_camp: 'This chat isn’t in exactly one camp, so nothing was saved.',
};

export function rejectionWords(reason: MemoryCommandRejection): string {
  return REJECTIONS[reason];
}

export function memoryNameOf(target: MemoryDestination): string {
  if (target.kind === 'about_me') return 'About me';
  return target.name ?? (target.kind === 'camp' ? 'a removed camp' : 'a deleted Spark');
}

export function rememberedWords(target: MemoryDestination): string {
  return target.kind === 'about_me'
    ? 'Remembered about you'
    : `Remembered for ${memoryNameOf(target)}`;
}

export function updatedWords(target: MemoryDestination): string {
  return target.kind === 'about_me'
    ? 'Updated a line about you'
    : `Updated a line for ${memoryNameOf(target)}`;
}

export function memoryPlace(target: MemoryDestination): string {
  if (target.kind === 'about_me') return 'About me';
  return `${memoryNameOf(target)}’s ${target.kind === 'camp' ? 'briefing' : 'memory'}`;
}

export function fullWords(target: MemoryDestination): string {
  if (target.kind === 'about_me') return ABOUT_ME_FULL;
  return `${memoryPlace(target)} is full, so this wasn’t saved.`;
}

export function destinationHint(parsed: ParsedMemoryCommand | null): string | null {
  if (!parsed || parsed.kind === 'rejected') return null;
  if (parsed.kind === 'camp') {
    return `Saves to ${parsed.camp.name}’s briefing · this camp only · no message is sent`;
  }
  return parsed.kind === 'about_me'
    ? 'Saves to About me · no message is sent'
    : `Saves to ${parsed.spark.name}’s memory · all camps · no message is sent`;
}
