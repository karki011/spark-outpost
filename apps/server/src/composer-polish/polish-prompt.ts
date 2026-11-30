export interface PolishContext {
  draft: string;
  agent: string;
}

export interface PolishedDraft {
  text: string;
  questions: string[];
}

const INSTRUCTIONS = `You rewrite a draft message that a developer is about to send to a coding agent, so the agent understands it on the first read. You are not the agent: do not answer the message, do the work, or use any tool. Reply with the rewritten message only, in the format below.

Rules:
- Keep the author's intent, language and tone. Never add a requirement, file, name or fact the draft does not contain.
- Keep @mentions, /commands, file paths, code, links and quoted text exactly as written.
- State the goal first, plainly. Add short "Done when" bullets (the outcome and how to check it) and "Don't change" bullets only when the draft implies them.
- A short, already clear draft stays short; return it nearly unchanged.
- Where you had to guess what the author meant, keep the guess out of the rewrite and ask about it under <questions>, one line each. Leave <questions> empty when nothing is unclear.

Format:
<prompt>
the rewritten message
</prompt>
<questions>
- one question per line
</questions>`;

export function polishPrompt(context: PolishContext): string {
  return `${INSTRUCTIONS}\n\nAgent: ${context.agent}\n\n<draft>\n${context.draft}\n</draft>`;
}

function between(text: string, open: string, close: string): string | null {
  const start = text.indexOf(open);
  const end = text.lastIndexOf(close);
  if (start === -1 || end < start) return null;
  return text.slice(start + open.length, end).trim();
}

function questionLines(block: string | null): string[] {
  if (!block) return [];
  return block
    .split('\n')
    .map((line) => line.replace(/^\s*[-*•]\s*/, '').trim())
    .filter((line) => line.length > 0);
}

export function parsePolish(reply: string): PolishedDraft {
  const closed = reply.lastIndexOf('</prompt>');
  if (closed === -1) return { text: reply.trim(), questions: [] };
  const text = between(reply.slice(0, closed + '</prompt>'.length), '<prompt>', '</prompt>');
  const rest = reply.slice(closed + '</prompt>'.length);
  return {
    text: text ?? reply.trim(),
    questions: questionLines(between(rest, '<questions>', '</questions>')),
  };
}
