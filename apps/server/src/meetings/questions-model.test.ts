import { describe, expect, it } from 'vitest';
import { assistantPick } from '../companion/assistant-model.ts';
import { meetingQuestionsOn } from './questions-model.ts';

const CLAUDE = [
  { id: 'default', label: 'Default (recommended)' },
  { id: 'sonnet', label: 'Sonnet 5.5' },
  { id: 'opus[1m]', label: 'Opus 5.5' },
];
const EFFORTS = ['low', 'medium', 'high'];
const base = { provider: 'claude' as const, pick: null, effort: null, offered: CLAUDE };

describe('the model a new meeting’s questions start on', () => {
  it('is the fast model and effort Ask Spark uses when nothing was picked', () => {
    const askSpark = assistantPick(
      { modelChoice: 'fast', model: null, effort: null },
      'claude',
      CLAUDE,
      EFFORTS,
    );
    const start = meetingQuestionsOn({ ...base, efforts: EFFORTS });
    expect(start).toMatchObject({ provider: 'claude', model: 'sonnet', effort: 'medium' });
    expect([start.model, start.effort]).toEqual([askSpark.model, askSpark.effort]);
    expect(start.modelLabel).toBeTruthy();
    expect(meetingQuestionsOn({ ...base, efforts: ['low', 'high'] }).effort).toBe('low');
  });

  it('keeps the picked model, with no effort the user did not pick', () => {
    const pick = { id: 'opus[1m]', label: 'Opus 5.5' };
    expect(meetingQuestionsOn({ ...base, pick, efforts: EFFORTS })).toEqual({
      provider: 'claude',
      model: 'opus[1m]',
      modelLabel: 'Opus 5.5',
      effort: null,
    });
    expect(meetingQuestionsOn({ ...base, pick, effort: 'high', efforts: EFFORTS }).effort).toBe(
      'high',
    );
  });

  it('keeps a picked effort on the fast model', () => {
    expect(meetingQuestionsOn({ ...base, effort: 'high', efforts: EFFORTS })).toMatchObject({
      model: 'sonnet',
      effort: 'high',
    });
  });

  it('leaves the provider’s chat model when the fast model is not offered', () => {
    const older = [{ id: 'default', label: 'Default' }];
    expect(meetingQuestionsOn({ ...base, offered: older, efforts: EFFORTS })).toEqual({
      provider: 'claude',
      model: null,
      modelLabel: null,
      effort: null,
    });
    expect(
      meetingQuestionsOn({ ...base, offered: older, effort: 'low', efforts: EFFORTS }).effort,
    ).toBe('low');
    expect(meetingQuestionsOn({ ...base, provider: 'custom', efforts: EFFORTS }).model).toBeNull();
  });

  it('drops the fast effort when the provider offers neither medium nor low', () => {
    expect(meetingQuestionsOn({ ...base, efforts: ['high', 'max'] })).toMatchObject({
      model: 'sonnet',
      effort: null,
    });
  });
});
