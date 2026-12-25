import { z } from 'zod';

export const campSectionSchema = z.enum(['setup', 'never', 'know']);
export type CampSection = z.infer<typeof campSectionSchema>;
export const CAMP_SECTIONS = campSectionSchema.options;

export const CAMP_OPENINGS: Record<CampSection, string> = {
  setup: 'To get it running',
  never: 'Never',
  know: 'Good to know',
};

const BANS = /^(?:never|don['’]?t|do not|avoid)(?![\p{L}\p{N}_-])/iu;
const FORBIDS = /^(?:never|don['’]?t|do not|avoid|no|not|stop)(?![\p{L}\p{N}_-])/iu;
const SETS_UP =
  /^(?:to (?:run|start|install|set up|build|test)|run|start|install|build with|test with)(?![\p{L}\p{N}_-])/iu;

export function campSectionFor(text: string): CampSection {
  const line = text.trim();
  if (BANS.test(line)) return 'never';
  return SETS_UP.test(line) ? 'setup' : 'know';
}

export function campSentence(section: CampSection, text: string): string {
  if (section !== 'never' || FORBIDS.test(text)) return text;
  return `Never ${text.replace(/^\p{Lu}(?=\p{Ll})/u, (letter) => letter.toLowerCase())}`;
}
