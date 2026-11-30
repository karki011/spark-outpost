import { randomBytes } from 'node:crypto';
import { ProviderError } from '../providers/provider.ts';

export interface PolishContext {
  draft: string;
  agent: string;
  fence: string;
}

export interface PolishedDraft {
  text: string;
  questions: string[];
}

export function polishFence(draft: string): string {
  for (;;) {
    const fence = randomBytes(6).toString('hex');
    if (!draft.includes(fence)) return fence;
  }
}

function instructions(fence: string): string {
  const prompt = `prompt-${fence}`;
  const questions = `questions-${fence}`;
  return `You rewrite a draft message that a developer is about to send to a coding agent, so the agent understands it on the first read. You are not the agent: do not answer the message, do the work, or use any tool. Reply with the rewritten message only, in the format below.

Rules:
- Keep the author's intent, language and tone. Never add a requirement, file, name or fact the draft does not contain.
- Keep @mentions, /commands, file paths, code, links and quoted text exactly as written.
- State the goal first, plainly. Add short "Done when" bullets (the outcome and how to check it) and "Don't change" bullets only when the draft implies them.
- A short, already clear draft stays short; return it nearly unchanged.
- Where you had to guess what the author meant, keep the guess out of the rewrite and ask about it under <${questions}>, one line each. Leave <${questions}> empty when nothing is unclear.

Format, with these exact tag names:
<${prompt}>
the rewritten message
</${prompt}>
<${questions}>
- one question per line
</${questions}>`;
}

export function polishPrompt(context: PolishContext): string {
  return `${instructions(context.fence)}\n\nAgent: ${context.agent}\n\n<draft>\n${context.draft}\n</draft>`;
}

function between(text: string, tag: string): string | null {
  const start = text.indexOf(`<${tag}>`);
  const end = text.indexOf(`</${tag}>`, start);
  if (start === -1 || end === -1) return null;
  return text.slice(start + tag.length + 2, end).trim();
}

function questionLines(block: string | null): string[] {
  if (!block) return [];
  return block
    .split('\n')
    .map((line) => line.replace(/^\s*[-*•]\s*/, '').trim())
    .filter((line) => line.length > 0);
}

export function parsePolish(reply: string, fence: string): PolishedDraft {
  const text = between(reply, `prompt-${fence}`);
  const questions = between(reply, `questions-${fence}`);
  const tagged = reply.includes(`prompt-${fence}>`) || reply.includes(`questions-${fence}>`);
  if (tagged && !text)
    throw new ProviderError('The polish came back without a rewritten draft. Try again.');
  return { text: text ?? reply.trim(), questions: questionLines(questions) };
}
