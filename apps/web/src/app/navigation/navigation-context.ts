import { createContext, useContext } from 'react';
import type { ScoutMood } from '../../brand/BlobScout.tsx';
import type { VIEWS, AppView } from '../Destinations.tsx';

export interface NavigationProps {
  view: AppView;
  waiting: number;
  ticketsWaiting: number;
  ticketNotices: number;
  githubUpdates: boolean;
  mood: ScoutMood;
  onView: (view: AppView) => void;
  onSettings: () => void;
  onNew: () => string;
  onOpenChat: (id: string) => void;
  openPull: (id: string, mine: boolean) => void;
}

interface NavigationState extends NavigationProps {
  search: () => void;
  pickCamp: () => void;
  destinations: typeof VIEWS;
  shortcuts: AppView[];
  pins: AppView[];
  pinLimit: number;
  savePins: (pins: AppView[], mode?: 'replace' | ReadonlySet<AppView>) => boolean;
  pin: (id: AppView) => boolean;
}
export const Context = createContext<NavigationState | null>(null);
export function useNavigation() {
  const navigation = useContext(Context);
  if (!navigation) throw new Error('Navigation needs a workspace');
  return navigation;
}
