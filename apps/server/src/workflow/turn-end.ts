export interface TurnEnd {
  reach(): void;
  reached(): boolean;
  within(ms: number): Promise<boolean>;
}

export function createTurnEnd(): TurnEnd {
  let over = false;
  let tell: () => void = () => undefined;
  const ending = new Promise<void>((resolve) => {
    tell = resolve;
  });
  return {
    reach() {
      over = true;
      tell();
    },
    reached: () => over,
    async within(ms) {
      if (over) return true;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const passed = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, ms);
      });
      await Promise.race([ending, passed]);
      clearTimeout(timer);
      return over;
    },
  };
}
