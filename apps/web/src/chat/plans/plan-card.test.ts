import { describe, expect, it } from 'vitest';
import { PLAN_CARD_MAX_LINES, type ConversationDetail } from '@spark-outpost/contracts';
import {
  cardIsPlanLine,
  cardPointsToPlan,
  planningLine,
  planPointerText,
  planTabShows,
  reviewTarget,
} from './plan-card.ts';

const RUN = '00000000-0000-4000-8000-000000000001';
const EARLIER = '00000000-0000-4000-8000-000000000002';

function lines(count: number): string {
  return ['# Add CSV export', ...Array.from({ length: count - 1 }, (_, at) => `${at + 1}. Step`)]
    .join('\n\n')
    .concat('\n');
}

function facts(
  planPhase: 'planning' | 'ready' | null,
  planned: string[] = [],
): Pick<ConversationDetail, 'conversation' | 'plans'> {
  return {
    conversation: { planPhase, latestRun: { id: RUN } },
    plans: { saved: [], lines: [], planned },
  } as unknown as Pick<ConversationDetail, 'conversation' | 'plans'>;
}

describe('the plan on its approval card', () => {
  it('keeps the whole plan on the card up to 12 lines of text', () => {
    const open = { canOpenPlan: true, phone: false };
    expect(cardPointsToPlan({ ...open, plan: lines(PLAN_CARD_MAX_LINES) })).toBe(false);
    expect(cardPointsToPlan({ ...open, plan: lines(PLAN_CARD_MAX_LINES + 1) })).toBe(true);
  });

  it('counts lines with text, not the blank lines between them', () => {
    const spaced = Array.from({ length: 12 }, (_, at) => `Line ${at}`).join('\n\n\n');
    expect(cardPointsToPlan({ plan: spaced, canOpenPlan: true, phone: false })).toBe(false);
  });

  it('keeps the whole plan on the card on a phone and where no Plan tab can open', () => {
    const plan = lines(40);
    expect(cardPointsToPlan({ plan, canOpenPlan: true, phone: true })).toBe(false);
    expect(cardPointsToPlan({ plan, canOpenPlan: false, phone: false })).toBe(false);
  });

  it('sums a long plan up by its first heading and its length', () => {
    expect(planPointerText(lines(14))).toEqual({
      title: 'Add CSV export',
      rest: '14 lines. Read it in the Plan tab.',
    });
    expect(planPointerText('\n\n').title).toBe('The plan');
  });
});

describe('the Planning started line', () => {
  it('is live on the running turn while the chat plans or its plan waits', () => {
    expect(planningLine(facts('planning'), RUN)).toBe('live');
    expect(planningLine(facts('ready', [RUN]), RUN)).toBe('live');
    expect(planningLine(facts('planning'), EARLIER)).toBeNull();
  });

  it('turns to the past once the plan is answered and is absent otherwise', () => {
    expect(planningLine(facts(null, [RUN]), RUN)).toBe('past');
    expect(planningLine(facts('planning', [EARLIER]), EARLIER)).toBe('past');
    expect(planningLine(facts(null, [EARLIER]), RUN)).toBeNull();
    expect(planningLine(facts(null), RUN)).toBeNull();
  });

  it('stays as it was on a turn that ended in Plan mode, so nothing moves when it ends', () => {
    const ended = { ...facts(null, [RUN]), plans: { saved: [], lines: [], inPlanMode: [RUN] } };
    expect(planningLine(ended as never, RUN)).toBe('live');
  });
});

describe('the Plan tab while the chat plans', () => {
  it('is there as soon as planning starts, before any draft', () => {
    expect(planTabShows({}, 'planning')).toBe(true);
    expect(planTabShows({}, 'ready')).toBe(true);
    expect(planTabShows({ hasPlan: true }, null)).toBe(true);
  });

  it('is absent with no plan and no planning, and while the chat has no Work panel task', () => {
    expect(planTabShows({}, null)).toBe(false);
    expect(planTabShows({ hasPlan: false }, null)).toBe(false);
    expect(planTabShows(null, 'planning')).toBe(false);
  });
});

describe('the Plan ready line in place of the card', () => {
  it('replaces the card wherever the Plan tab can open, short plans included', () => {
    expect(cardIsPlanLine({ canOpenPlan: true, phone: false, remote: false })).toBe(true);
  });

  it('keeps the full card on a phone, on a paired device and with no Plan tab', () => {
    expect(cardIsPlanLine({ canOpenPlan: true, phone: true, remote: false })).toBe(false);
    expect(cardIsPlanLine({ canOpenPlan: true, phone: false, remote: true })).toBe(false);
    expect(cardIsPlanLine({ canOpenPlan: false, phone: false, remote: false })).toBe(false);
  });

  it('opens the saved version of the card, or the card itself before one is known', () => {
    const cards = [{ approvalId: RUN, documentId: EARLIER }];
    expect(reviewTarget(RUN, cards)).toBe(EARLIER);
    expect(reviewTarget(RUN, [])).toBe(RUN);
  });
});
