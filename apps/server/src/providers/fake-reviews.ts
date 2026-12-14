const REVIEW_TRIGGER = '\n<chats>\n';
const HABIT_CUE = /^always /iu;

interface FakeReviewChat {
  chatId: string;
  messages: { from: string; id?: string; text: string }[];
}

function reviewChats(prompt: string): FakeReviewChat[] {
  const start = prompt.indexOf(REVIEW_TRIGGER) + REVIEW_TRIGGER.length;
  const block = prompt.slice(start, prompt.indexOf('\n</chats>', start));
  return (JSON.parse(block) as { chats: FakeReviewChat[] }).chats;
}

export function fakeReviewText(prompt: string): string | null {
  if (!prompt.includes(REVIEW_TRIGGER)) return null;
  return JSON.stringify({
    chats: reviewChats(prompt).map((chat) => ({
      chatId: chat.chatId,
      outcome: 'completed',
      habits: chat.messages
        .filter((message) => message.id && HABIT_CUE.test(message.text))
        .slice(0, 3)
        .map((message) => ({ messageId: message.id, kind: 'preference', text: message.text })),
    })),
  });
}
