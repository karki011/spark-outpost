import { redactText } from '../audit/redact.ts';

export function looksSecret(text: string): boolean {
  return redactText(text) !== text;
}
