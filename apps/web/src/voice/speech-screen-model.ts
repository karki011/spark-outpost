import type { ConversationSummary, Project } from '@spark-outpost/contracts';
import type { Panel } from '../island/island-model.ts';
import type { SpeechResult, SpeechState } from './speech-machine.ts';
export type ScreenChoice = { label: string; detail: string | null };

export interface SpeechScreenModel {
  pilotPreview?: string | null;
  state: SpeechState;
  shown: SpeechResult | null;
  choices: ScreenChoice[];
  selected: number;
  onSelect(index: number): void;
  onConfirm(index?: number): void;
  onStop(): void;
  onOpenSettings(): void;
  keepsPanel: boolean;
}

export interface SpeechIslandOptions {
  macControl: boolean;
  chatsLoaded: boolean;
  chats: readonly ConversationSummary[];
  projects: readonly Project[];
  panel: Panel | null;
  closeVoicePanel(): void;
  openPanel(panel: Panel, by?: 'screen' | 'guide'): void;
  replyTo(chat: ConversationSummary): void;
  openChat(id: string): void;
  compact(): void;
  pilotBusy(): void;
}
