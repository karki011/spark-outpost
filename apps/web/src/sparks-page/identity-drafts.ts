import type { TeammateFace, TeammateView } from '@spark-outpost/contracts';

export interface IdentityValues {
  name: string;
  role: string;
  face: TeammateFace | null;
  section: string;
}

type Field = keyof IdentityValues;

interface Edit<Value> {
  value: Value;
  base: Value;
}

export type IdentityEdits = { [K in Field]?: Edit<IdentityValues[K]> };

const FIELDS: readonly Field[] = ['name', 'role', 'face', 'section'];

function same(left: unknown, right: unknown): boolean {
  const plain = (value: unknown) => (typeof value === 'string' ? value.trim() : value);
  return JSON.stringify(plain(left)) === JSON.stringify(plain(right));
}

export function identityOf(
  spark: Pick<TeammateView, 'name' | 'role' | 'face' | 'faceAuto' | 'section'>,
): IdentityValues {
  return {
    name: spark.name,
    role: spark.role,
    face: spark.faceAuto ? null : spark.face,
    section: spark.section ?? '',
  };
}

function shownField<K extends Field>(
  saved: IdentityValues,
  edits: IdentityEdits,
  field: K,
): IdentityValues[K] {
  const edit = edits[field];
  if (!edit) return saved[field];
  const changed = !same(edit.value, edit.base);
  return changed || same(edit.base, saved[field]) ? edit.value : saved[field];
}

export function shownIdentity(saved: IdentityValues, edits: IdentityEdits): IdentityValues {
  return {
    name: shownField(saved, edits, 'name'),
    role: shownField(saved, edits, 'role'),
    face: shownField(saved, edits, 'face'),
    section: shownField(saved, edits, 'section'),
  };
}

export function editIdentity(
  saved: IdentityValues,
  edits: IdentityEdits,
  next: IdentityValues,
): IdentityEdits {
  const shown = shownIdentity(saved, edits);
  const edited: Record<string, Edit<unknown>> = { ...edits };
  for (const field of FIELDS) {
    if (JSON.stringify(next[field]) === JSON.stringify(shown[field])) continue;
    edited[field] = { value: next[field], base: saved[field] };
  }
  return edited as IdentityEdits;
}

function unsaved(edits: IdentityEdits): IdentityEdits | null {
  const kept = Object.entries(edits).filter(([, edit]) => !same(edit.value, edit.base));
  return kept.length > 0 ? (Object.fromEntries(kept) as IdentityEdits) : null;
}

export function withoutSaved(edits: IdentityEdits, sent: IdentityValues): IdentityEdits {
  const left = Object.entries(edits).filter(
    ([field, edit]) => JSON.stringify(edit.value) !== JSON.stringify(sent[field as Field]),
  );
  return Object.fromEntries(left) as IdentityEdits;
}

const drafts = new Map<string, IdentityEdits>();

export function identityEdits(sparkId: string): IdentityEdits {
  return drafts.get(sparkId) ?? {};
}

export function keepIdentityEdits(sparkId: string, edits: IdentityEdits): void {
  const kept = unsaved(edits);
  if (kept) drafts.set(sparkId, kept);
  else drafts.delete(sparkId);
}

export function forgetIdentityEdits(): void {
  drafts.clear();
}
