import { afterEach, expect, it } from 'vitest';
import type { TeammateFace } from '@spark-outpost/contracts';
import {
  editIdentity,
  forgetIdentityEdits,
  identityEdits,
  identityOf,
  keepIdentityEdits,
  shownIdentity,
  type IdentityValues,
} from './identity-drafts.ts';
import { sparkView } from './spark-test-support.ts';

const SKY: TeammateFace = { shape: 'round', color: 'sky' };
const pip = sparkView('Pip', { face: SKY, faceAuto: false, section: 'Ops' });
const saved = identityOf(pip);
const other = (): TeammateFace => ({ ...SKY, color: saved.face?.color === 'sky' ? 'moss' : 'sky' });

function renamed(update: Partial<IdentityValues>): IdentityValues {
  return { ...saved, ...update };
}

afterEach(forgetIdentityEdits);

it('reads a Spark’s own face as picked, and a face from its name as none', () => {
  expect(saved).toEqual({ name: 'Pip', role: 'Code reviewer', face: SKY, section: 'Ops' });
  expect(identityOf({ ...pip, faceAuto: true, section: null })).toMatchObject({
    face: null,
    section: '',
  });
});

it('an untouched form follows a live change to the face and the section', () => {
  const live = renamed({ face: other(), section: 'Reviewers' });

  expect(shownIdentity(live, {})).toEqual(live);
});

it('a face the user picked stays while the name, role and section follow a live change', () => {
  const picked = other();
  const edits = editIdentity(saved, {}, { ...saved, face: picked });
  const live = renamed({ name: 'New Pip', role: 'Docs writer', section: 'Reviewers' });

  expect(shownIdentity(live, edits)).toEqual({ ...live, face: picked });
});

it('a section the user typed stays while the face follows a live change', () => {
  const edits = editIdentity(saved, {}, { ...saved, section: 'Mine' });
  const live = renamed({ face: other(), section: 'Reviewers' });

  expect(shownIdentity(live, edits)).toEqual({ ...live, section: 'Mine' });
});

it('typing a space and nothing else is not an edit once the saved value changes', () => {
  const edits = editIdentity(saved, {}, { ...saved, name: 'Pip ' });

  expect(shownIdentity(saved, edits).name).toBe('Pip ');
  expect(shownIdentity(renamed({ name: 'New Pip' }), edits).name).toBe('New Pip');
});

it('keeps only fields that differ from what they were edited from', () => {
  const edits = editIdentity(saved, {}, { ...saved, name: 'Pip ', role: 'Release reviewer' });
  keepIdentityEdits(pip.id, edits);
  expect(Object.keys(identityEdits(pip.id))).toEqual(['role']);

  keepIdentityEdits(pip.id, editIdentity(saved, edits, saved));
  expect(identityEdits(pip.id)).toEqual({});
});
