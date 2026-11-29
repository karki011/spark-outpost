import { describe, expect, it } from 'vitest';
import { formQuestions, type AgentField, type AgentForm } from '@spark-outpost/contracts';
import { NO_ANSWER, pickView, plainPick, sendBlocker } from './checkpoint-model.ts';

const field: AgentField = {
  key: 'store',
  kind: 'one',
  question: 'Which store?',
  options: [
    { value: 'pg', label: 'Postgres (Recommended)', description: 'Already running' },
    { value: 'redis', label: 'Redis' },
  ],
  required: false,
  noteKey: null,
  otherValue: null,
  minimum: null,
  maximum: null,
  minLength: null,
  maxLength: null,
  minItems: null,
  maxItems: null,
  default: null,
};

function form(...fields: Partial<AgentField>[]): AgentForm {
  return {
    message: 'Questions',
    fields: fields.map((change, index) => ({ ...field, key: `q${index}`, ...change })),
  };
}

const picked = { picks: ['Redis'], text: '' };

describe('sendBlocker', () => {
  it('lets a form go with questions unanswered once one has an answer', () => {
    const asked = form({}, {});
    expect(sendBlocker(formQuestions(asked), [NO_ANSWER, picked], asked)).toBeNull();
  });

  it('points at the first question when nothing is answered and nothing has a default', () => {
    const asked = form({}, {});
    expect(sendBlocker(formQuestions(asked), [NO_ANSWER, NO_ANSWER], asked)).toBe(0);
    const preset = form({}, { kind: 'many', default: ['pg'] });
    expect(sendBlocker(formQuestions(preset), [NO_ANSWER, NO_ANSWER], preset)).toBeNull();
    const empty = form({}, { kind: 'many', default: [] });
    expect(sendBlocker(formQuestions(empty), [NO_ANSWER, NO_ANSWER], empty)).toBe(0);
  });

  it('points at a required question with no answer and no default', () => {
    const asked = form({}, { required: true }, { required: true, kind: 'many', default: ['pg'] });
    const questions = formQuestions(asked);
    expect(sendBlocker(questions, [picked, NO_ANSWER, NO_ANSWER], asked)).toBe(1);
    expect(sendBlocker(questions, [picked, { picks: [], text: 'SQLite' }, NO_ANSWER], asked)).toBe(
      null,
    );
  });

  it('needs one answer on a card that is not an agent form', () => {
    const questions = formQuestions(form({}, {}));
    expect(sendBlocker(questions, [NO_ANSWER, NO_ANSWER], undefined)).toBe(0);
    expect(sendBlocker(questions, [picked, NO_ANSWER], undefined)).toBeNull();
  });
});

describe('an answer marked Recommended', () => {
  it('is shown without the suffix, with its description', () => {
    const [question] = formQuestions(form({}));
    expect(pickView(question!, 'Postgres (Recommended)')).toEqual({
      label: 'Postgres',
      recommended: true,
      description: 'Already running',
    });
    expect(pickView(question!, 'Redis')).toEqual({
      label: 'Redis',
      recommended: false,
      description: null,
    });
    expect(plainPick('(Recommended)')).toBe('(Recommended)');
  });
});
