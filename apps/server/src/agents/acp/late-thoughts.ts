export function createLateThoughts() {
  let writing: string | null = null;
  return {
    wrote(messageId: string | null) {
      writing = messageId;
    },
    is: (messageId: string | null | undefined) =>
      typeof messageId === 'string' && messageId !== '' && messageId === writing,
  };
}
