import type { SteerRequests } from '../../providers/provider.ts';
import { PROMPT_TAKEN_WAIT_MS } from '../../providers/steer-limits.ts';

export interface PromptTaken {
  sent(): void;
  answered(): void;
  steeringAfter(steering: SteerRequests | undefined): SteerRequests | undefined;
}

export function createPromptTaken(waitMs = PROMPT_TAKEN_WAIT_MS): PromptTaken {
  let taken: Promise<void> = Promise.resolve();
  let answered: () => void = () => undefined;
  return {
    sent() {
      answered();
      taken = new Promise((resolve) => {
        const timer = setTimeout(resolve, waitMs);
        answered = () => {
          clearTimeout(timer);
          resolve();
        };
      });
    },
    answered: () => answered(),
    steeringAfter(steering) {
      if (!steering) return undefined;
      return {
        attach: (send) =>
          steering.attach(async (text, receipt) => {
            await taken;
            return send(text, receipt);
          }),
        cannotSteer: () => steering.cannotSteer?.(),
      };
    },
  };
}
