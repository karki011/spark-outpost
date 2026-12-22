import { createContext, useContext } from 'react';

export const FindingContext = createContext(false);

export function useFinding(): boolean {
  return useContext(FindingContext);
}
