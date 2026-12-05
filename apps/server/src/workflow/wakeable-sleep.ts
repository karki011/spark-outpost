export interface WakeableSleep {
  wake(): void;
  sleep(ms: number): Promise<void>;
}

export function wakeableSleep(): WakeableSleep {
  let wakeUp: (() => void) | null = null;
  let wokenWhileAwake = false;

  return {
    wake() {
      if (wakeUp) wakeUp();
      else wokenWhileAwake = true;
    },
    sleep(ms) {
      if (wokenWhileAwake) {
        wokenWhileAwake = false;
        return Promise.resolve();
      }
      return new Promise<void>((resolve) => {
        const finish = () => {
          clearTimeout(timer);
          wakeUp = null;
          resolve();
        };
        const timer = setTimeout(finish, ms);
        wakeUp = finish;
      });
    },
  };
}
