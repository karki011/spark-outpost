import type { TurnHandlers } from './live-binding.ts';

export interface OpenAsks {
  any(): boolean;
  watch(handlers: TurnHandlers): TurnHandlers;
}

export function createOpenAsks(): OpenAsks {
  let open = 0;
  const whileOpen = async <T>(answer: () => T | Promise<T>): Promise<T> => {
    open += 1;
    try {
      return await answer();
    } finally {
      open -= 1;
    }
  };
  return {
    any: () => open > 0,
    watch: (handlers) => ({
      ...handlers,
      permission: (...ask) => whileOpen(() => handlers.permission(...ask)),
      question: (...ask) => whileOpen(() => handlers.question(...ask)),
    }),
  };
}
