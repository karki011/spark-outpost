import {
  MEMORY_LINE_MAX_LENGTH,
  type MemoryCommandRejection,
  type MemoryDestination,
  type MemoryLineProblem,
  type ParsedMemoryCommand,
} from '@spark-outpost/contracts';

export const SECRET_LINE = 'Remove sensitive information before saving.';
export const ABOUT_ME_FULL = 'About me is full, so this wasn’t saved.';
export const FORGOTTEN_LINE =
  'You removed this from About me before, so it wasn’t saved. Add it back in Settings → Memory.';
export const SPARK_GONE = 'That Spark no longer exists, so nothing was saved.';

const PROBLEMS: Record<MemoryLineProblem, string> = {
  empty: 'Say what to remember.',
  too_long: `That is over ${MEMORY_LINE_MAX_LENGTH} characters. Shorten it and save again.`,
  multiline: 'Keep it to one line.',
  heading: 'A line can’t start with #.',
};

export function lineProblemWords(problem: MemoryLineProblem | null): string {
  return problem ? PROBLEMS[problem] : 'That line can’t be saved.';
}

const REJECTIONS: Record<MemoryCommandRejection, string> = {
  unknown_name: 'No Spark has that name, so nothing was saved.',
  several_names: 'A line is saved for one Spark at a time, so nothing was saved.',
  mixed:
    'Nothing was saved: this asks for something else too. Send the line to remember on its own.',
  multiline: 'Nothing was saved: a line to remember is one line.',
};

export function rejectionWords(reason: MemoryCommandRejection): string {
  return REJECTIONS[reason];
}

export function sparkNameOf(target: MemoryDestination): string {
  return target.kind === 'spark' ? (target.name ?? 'a deleted Spark') : 'About me';
}

export function rememberedWords(target: MemoryDestination): string {
  return target.kind === 'about_me'
    ? 'Remembered about you'
    : `Remembered for ${sparkNameOf(target)}`;
}

export function updatedWords(target: MemoryDestination): string {
  return target.kind === 'about_me'
    ? 'Updated a line about you'
    : `Updated a line for ${sparkNameOf(target)}`;
}

export function fullWords(target: MemoryDestination): string {
  return target.kind === 'about_me'
    ? ABOUT_ME_FULL
    : `${sparkNameOf(target)}’s memory is full, so this wasn’t saved.`;
}

export function destinationHint(parsed: ParsedMemoryCommand | null): string | null {
  if (!parsed || parsed.kind === 'rejected') return null;
  return parsed.kind === 'about_me'
    ? 'Saves to About me · no message is sent'
    : `Saves to ${parsed.spark.name}’s memory · all camps · no message is sent`;
}
