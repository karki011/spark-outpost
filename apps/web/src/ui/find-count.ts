export interface FoundCount {
  active: number;
  matches: number;
}

export function foundLabel(text: string, found: FoundCount | null): string {
  if (text === '' || found === null) return '';
  if (found.matches === 0) return 'No matches';
  return `${found.active} of ${found.matches}`;
}
