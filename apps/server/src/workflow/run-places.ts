export interface RunPlace {
  path: string;
  root: string;
}

export interface RunPlaces {
  project_roots: string[];
  step_checkout: RunPlace | null;
  round_place: RunPlace | null;
}

export function roundPlace(row: RunPlaces): RunPlace | null {
  const round = row.round_place;
  if (!round || !row.project_roots.includes(round.root)) return null;
  return round.path === row.project_roots[0] ? null : round;
}

export function stepRoots(row: RunPlaces): string[] {
  const checkout = row.step_checkout ?? roundPlace(row);
  if (!checkout) return row.project_roots;
  return [checkout.path, ...row.project_roots.filter((root) => root !== checkout.root)];
}
