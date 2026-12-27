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
