import {
  CAMP_OPENINGS,
  campSentence,
  type AddCampMemoryResponse,
  type CampMemoryLine,
  type CampSection,
  type EditCampMemoryResponse,
} from '@spark-outpost/contracts';
import { SECRET_LINE, lineProblemWords } from '../memory-words.ts';

const STARTS_WITH_NEVER = /^never\s+/i;
const FULL = 'This briefing is full. Remove or shorten a line first.';

export interface BriefingPartText {
  opening: string;
  sentences: { id: string; text: string }[];
}

function ended(text: string): string {
  return /[.!?:;]$/.test(text) ? text : `${text}.`;
}

function capitalised(text: string): string {
  return text.replace(/^\p{Ll}/u, (letter) => letter.toUpperCase());
}

export function partText(
  section: CampSection,
  lines: readonly Pick<CampMemoryLine, 'id' | 'text'>[],
): BriefingPartText {
  const sentences = lines.map(({ id, text }, index) => {
    const sentence = ended(campSentence(section, text));
    return { id, text: index === 0 ? sentence : capitalised(sentence) };
  });
  const first = sentences[0];
  if (section === 'never' && first && STARTS_WITH_NEVER.test(first.text)) {
    first.text = first.text.replace(STARTS_WITH_NEVER, '');
    return { opening: CAMP_OPENINGS.never, sentences };
  }
  return { opening: `${CAMP_OPENINGS[section]}:`, sentences };
}

export function previewText(lines: readonly { section: CampSection; text: string }[]): string {
  return lines
    .map(({ section, text }) => capitalised(ended(campSentence(section, text))))
    .join(' ')
    .replaceAll('`', '');
}

export function addProblem({ result }: AddCampMemoryResponse): string | null {
  const { outcome, reason } = result;
  if (outcome === 'added' || outcome === 'duplicate') return null;
  if (outcome === 'full') return FULL;
  if (outcome === 'secret') return SECRET_LINE;
  return lineProblemWords(reason === 'renamed' || reason === 'missing' ? null : reason);
}

export function editProblem(answer: EditCampMemoryResponse, lineId: string): string | null {
  if (answer.outcome === 'saved') return null;
  if (answer.outcome === 'conflict') {
    const newer = answer.view.lines.find((entry) => entry.id === lineId)?.text ?? '';
    return `This changed while you were editing. It now says “${newer}”. Save again to replace it with your text.`;
  }
  if (answer.outcome === 'duplicate') return 'Another sentence already says this.';
  if (answer.outcome === 'full') return 'That would pass the character limit. Shorten it.';
  return answer.outcome === 'secret' ? SECRET_LINE : lineProblemWords(answer.reason);
}
