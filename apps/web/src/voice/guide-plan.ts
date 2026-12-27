import { guideTarget, guideInk, type ScreenAction } from '@spark-outpost/contracts';

export interface GuideStep {
  label: string;
  style: NonNullable<ScreenAction['style']>;
  caption?: string;
  strokes?: number[][][];
}
export interface GuideModel extends GuideStep {
  step: number;
  total: number;
  next(): void;
  back(): void;
  finish(): void;
  takeOver(): void;
}
export function guideQuestion(label: string) {
  return 'Where is the ' + label + ' button?';
}

function step(name: string, style: GuideStep['style']): GuideStep | null {
  const label = name
    .trim()
    .replace(/^the /i, '')
    .replace(/ (?:button|control|checkbox|switch)$/i, '')
    .trim();
  if (!label || guideTarget(guideQuestion(label)) !== label) return null;
  return { label, style };
}

export function spokenGuide(text: string): GuideStep[] | null {
  if (text.length > 600 || /\p{C}/u.test(text)) return null;
  const phrase = text
    .trim()
    .replace(/^(?:(?:could|can|would) you )?(?:please )?/i, '')
    .replace(/[?!.]+$/, '');
  const note =
    /^(?:write|put a note saying) (.{1,96}?) (?:beside|next to|above|by) (?:the )?(.+?) (?:button|control)$/i.exec(
      phrase,
    );
  if (note) {
    const target = step(note[2]!, 'arrow');
    const caption = note[1]!.replace(/^[“"]|[,”"]+$/g, '').trim();
    return target && caption ? [{ ...target, caption }] : null;
  }
  const match =
    /^(guide me (?:through|to)|walk me through|(?:draw |put )?an? arrow (?:to|at|on|pointing to)|(?:draw a )?circle(?: around)?|spotlight|(?:(?:draw |sketch )(?:a )?(?:pencil )?check(?: ?mark)?|(?:a )?check ?mark) (?:on|over)|underline) (.+)$/i.exec(
      phrase,
    );
  if (!match) return null;
  const verb = match[1]!.toLowerCase();
  const task = match[2]!;
  if (
    /^(?:(?:draw a )?circle(?: around)?|underline|spotlight)$/.test(verb) &&
    !/ (?:button|control|checkbox|switch)$/i.test(task)
  )
    return null;
  if (
    /^(?:how |using |creating |making |setting |adding |opening |changing |linking |building |installing |to |the process )/i.test(
      task,
    )
  )
    return null;
  const parts = task.split(/[, .]+(?:and )?then[, ]+/i);
  if (parts.length > 8) return null;
  const steps: GuideStep[] = [];
  for (const part of parts) {
    const item = step(
      part.replace(/^(?:click|press|tap) /i, ''),
      verb.includes('arrow') ? 'arrow' : verb === 'spotlight' ? 'spotlight' : 'circle',
    );
    if (!item) return null;
    if (verb.includes('check') || verb === 'underline') {
      item.style = 'pencil';
      item.strokes =
        verb === 'underline'
          ? [
              [
                [0, 0.94],
                [0.3, 0.88],
                [0.65, 0.9],
                [1, 0.84],
              ],
            ]
          : [
              [
                [0.05, 0.52],
                [0.38, 0.85],
                [0.95, 0.1],
              ],
            ];
    }
    steps.push(item);
  }
  return steps;
}

export function suggestedGuide(question: string, answer: string) {
  if (!/\b(?:guide me|walk me through)\b/i.test(question) || answer.length > 12000) return null;
  const steps: GuideStep[] = [];
  for (const line of answer.split('\n')) {
    const match = /^(\d+)[.)] +\*\*([^*]+)\*\* *(?:—|:|-) *([^<]+?)(?: *<!--ink:(.+)-->)?$/.exec(
      line.trim(),
    );
    if (!match) {
      if (/^\d+[.)]/.test(line.trim())) return null;
      continue;
    }
    if (Number(match[1]) !== steps.length + 1 || steps.length === 8) return null;
    const item = step(match[2]!, 'arrow');
    if (!item || /\p{C}/u.test(match[3]!) || match[3]!.length > 96) return null;
    item.caption = match[3]!.trim();
    if (match[4]) {
      try {
        const strokes: unknown = JSON.parse(match[4]);
        if (Array.isArray(strokes) && strokes.length && guideInk({ style: 'pencil', strokes })) {
          item.style = 'pencil';
          item.strokes = strokes;
        }
      } catch {
        return null;
      }
    }
    steps.push(item);
  }
  return steps.length ? steps : null;
}
