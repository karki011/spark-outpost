export const MAX_IDLE_AGENTS = 4;

export interface IdleAgents {
  rested(agent: object, close: () => void): void;
  left(agent: object): void;
}

export function createIdleAgents(max = MAX_IDLE_AGENTS): IdleAgents {
  const resting = new Map<object, () => void>();
  const closeLongestResting = () => {
    for (const [agent, close] of resting) {
      if (resting.size <= max) return;
      resting.delete(agent);
      close();
    }
  };
  return {
    rested(agent, close) {
      resting.delete(agent);
      resting.set(agent, close);
      closeLongestResting();
    },
    left(agent) {
      resting.delete(agent);
    },
  };
}
