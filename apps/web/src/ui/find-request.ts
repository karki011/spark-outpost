export type FindRequestKind = 'open' | 'next' | 'previous' | 'selection';

export interface FindRequest {
  id: number;
  kind: FindRequestKind;
  text?: string;
}

export function nextFindRequest(
  before: FindRequest | null,
  kind: FindRequestKind,
  text?: string,
): FindRequest {
  return { id: (before?.id ?? 0) + 1, kind, ...(text === undefined ? {} : { text }) };
}
