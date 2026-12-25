import { redactText } from '../audit/redact.ts';

export function plainLine(text: string): string {
  return text
    .replace(/\p{Cc}+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function looksSecret(text: string): boolean {
  return redactText(text) !== text;
}
