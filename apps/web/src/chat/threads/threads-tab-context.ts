import { createContext } from 'react';

export const OpenThreadsContext = createContext<(() => void) | null>(null);
