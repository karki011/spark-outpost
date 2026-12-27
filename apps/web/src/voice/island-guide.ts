import { guideFollowUp } from '@spark-outpost/contracts';
import type { SpeechSeed } from './speech-seed.tsx';
import { guideQuestion, type GuideModel, type GuideStep } from './guide-plan.ts';

export function islandGuide(
  seed: SpeechSeed | null,
  show: (seed: SpeechSeed) => void,
  finish: () => void,
) {
  const plan = seed?.kind === 'ask' && seed.screen ? seed.plan : undefined;
  function startGuide(steps: GuideStep[], index = 0) {
    const item = steps[index];
    if (!item) return finish();
    show({
      kind: 'ask',
      id: 0,
      question: guideQuestion(item.label),
      answer: null,
      screen: true,
      plan: { steps, index },
    });
  }
  const item = plan?.steps[plan.index];
  const guide: GuideModel | undefined =
    plan && item
      ? {
          ...item,
          step: plan.index + 1,
          total: plan.steps.length,
          next: () => startGuide(plan.steps, plan.index + 1),
          back: () => startGuide(plan.steps, Math.max(0, plan.index - 1)),
          finish,
          takeOver: () =>
            show({
              kind: 'pilot',
              id: 0,
              request: { id: crypto.randomUUID(), content: 'Press the ' + item.label + ' button' },
            }),
        }
      : undefined;
  function navigate(text: string) {
    if (!guide) return false;
    const phrase = text
      .trim()
      .toLowerCase()
      .replace(/[.!?]+$/, '');
    if (/^(?:next(?: step)?|continue guide)$/.test(phrase)) guide.next();
    else if (/^(?:previous step|go back|back one step)$/.test(phrase)) guide.back();
    else if (/^(?:stop|stop guide|stop guiding|finish guide|end guide|done)$/.test(phrase))
      guide.finish();
    else if (!guideFollowUp(phrase)) return false;
    return true;
  }
  return { guide, startGuide, navigate };
}
