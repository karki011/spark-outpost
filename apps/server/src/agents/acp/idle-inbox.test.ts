import { describe, expect, it } from 'vitest';
import type {
  ProviderMessage,
  SteerOutcome,
  SteerReceipt,
  SteerRequests,
} from '../../providers/provider.ts';
import { createIdleInbox, deliveringWhenIdle, holdingWhileAsked } from './idle-inbox.ts';

function listener() {
  let send: ((text: ProviderMessage, receipt?: SteerReceipt) => Promise<SteerOutcome>) | null =
    null;
  const steering: SteerRequests = {
    attach(sender) {
      send = sender;
      return () => {
        send = null;
      };
    },
  };
  return { steering, current: () => send };
}

describe('the idle inbox', () => {
  it('listens for messages only while the agent waits on background work', async () => {
    const { steering, current } = listener();
    const inbox = createIdleInbox(steering);
    expect(current()).toBeNull();

    inbox.open();
    expect(await current()?.('Any news?')).toBe(true);
    expect(inbox.take()?.message).toBe('Any news?');

    inbox.close();
    expect(current()).toBeNull();
  });

  it('takes a message for the session while waiting and steers it otherwise', async () => {
    const { steering, current } = listener();
    const inbox = createIdleInbox();
    const steered: ProviderMessage[] = [];
    deliveringWhenIdle(steering, inbox)?.attach(async (text) => {
      steered.push(text);
      return true;
    });

    await current()?.('during the turn');
    inbox.open();
    await current()?.('during the wait');

    expect(steered).toEqual(['during the turn']);
    expect(inbox.take()?.message).toBe('during the wait');
  });

  it('passes on that the agent cannot steer', () => {
    let told = 0;
    const steering: SteerRequests = {
      attach: () => () => undefined,
      cannotSteer: () => {
        told += 1;
      },
    };
    deliveringWhenIdle(steering, createIdleInbox())?.cannotSteer?.();
    expect(told).toBe(1);
  });
});

describe('a message held while the agent runs its own follow-up', () => {
  function heldInbox(ceilingMs: number) {
    let time = 1_000;
    const inbox = createIdleInbox(undefined, { ceilingMs, now: () => time });
    inbox.open();
    inbox.hold(true);
    return {
      inbox,
      pass: (ms: number) => {
        time += ms;
      },
    };
  }

  it('is refused until it has waited for the ceiling, then taken for the session once', () => {
    const { inbox, pass } = heldInbox(120_000);

    expect(inbox.deliver('Do it')).toBe('later');
    pass(119_999);
    expect(inbox.deliver('Do it')).toBe('later');
    expect(inbox.take()).toBeNull();

    pass(1);
    expect(inbox.deliver('Do it')).toBe('overdue');
    expect(inbox.take()?.message).toBe('Do it');
    expect(inbox.take()).toBeNull();
  });

  it('wakes the waiting turn when the ceiling lets the message in', async () => {
    const { inbox, pass } = heldInbox(50);
    const arrived = inbox.arrived();
    inbox.deliver('Do it');
    pass(50);
    inbox.deliver('Do it');

    await expect(arrived).resolves.toBeUndefined();
  });

  it('counts the wait from the first refusal, not from when the follow-up began', () => {
    const { inbox, pass } = heldInbox(100);
    pass(10_000);

    expect(inbox.deliver('Do it')).toBe('later');
    pass(99);
    expect(inbox.deliver('Do it')).toBe('later');
  });

  it('starts a fresh wait after the follow-up ends and another begins', () => {
    const { inbox, pass } = heldInbox(100);
    expect(inbox.deliver('First')).toBe('later');
    pass(90);
    inbox.hold(false);
    inbox.hold(true);
    pass(20);

    expect(inbox.deliver('Second')).toBe('later');
  });

  it('is never taken after the wait has closed', () => {
    const { inbox, pass } = heldInbox(100);
    inbox.deliver('Do it');
    pass(100);
    inbox.close();

    expect(inbox.deliver('Do it')).toBe(false);
    expect(inbox.take()).toBeNull();
  });
});

describe('a message for an agent that reads while it works on its own', () => {
  it('is taken at once, and held only while the agent waits for an answer from the user', () => {
    let asking = true;
    const inbox = createIdleInbox(undefined, { readsWhileWorking: () => !asking });
    inbox.open();
    inbox.hold(true);

    expect(inbox.deliver('Do it')).toBe('later');
    asking = false;
    expect(inbox.deliver('Do it')).toBe(true);
    expect(inbox.take()?.message).toBe('Do it');
  });
});

describe('a message from one of the chat’s own threads', () => {
  const fromChat = (): SteerReceipt => ({
    fromChat: true,
    stored: () => undefined,
    prompted: () => true,
    promptFailed: () => undefined,
  });

  it('is taken as a follow-up prompt while the agent waits', () => {
    const inbox = createIdleInbox();
    inbox.open();

    expect(inbox.deliver('Update', fromChat())).toBe(true);
    expect(inbox.take()?.message).toBe('Update');
  });

  it('is taken while the agent works in the wait when the agent reads then', () => {
    const inbox = createIdleInbox(undefined, { readsWhileWorking: () => true });
    inbox.open();
    inbox.hold(true);

    expect(inbox.deliver('Update', fromChat())).toBe(true);
    expect(inbox.take()?.message).toBe('Update');
  });

  it('waits, with no ceiling, while an agent that cannot read then works in the wait', () => {
    const inbox = createIdleInbox(undefined, { ceilingMs: 0 });
    inbox.open();
    inbox.hold(true);

    expect(inbox.deliver('Update', fromChat())).toBe('later');
    expect(inbox.deliver('Update', fromChat())).toBe('later');
    expect(inbox.take()).toBeNull();
    expect(inbox.deliver('From the user')).toBe('overdue');
  });

  it('waits while an approval or a question is open', () => {
    let asking = true;
    const inbox = createIdleInbox(undefined, { asksOpen: () => asking });
    inbox.open();

    expect(inbox.deliver('Update', fromChat())).toBe('later');
    expect(inbox.deliver('From the user')).toBe(true);
    asking = false;
    expect(inbox.deliver('Update', fromChat())).toBe(true);
  });

  it('is steered into an agent that still works on its prompt', async () => {
    const { steering, current } = listener();
    const inbox = createIdleInbox();
    const steered: ProviderMessage[] = [];
    deliveringWhenIdle(steering, inbox)?.attach(async (text) => {
      steered.push(text);
      return true;
    });

    expect(await current()?.('Update', fromChat())).toBe(true);
    expect(steered).toEqual(['Update']);
    inbox.open();
    expect(await current()?.('Report', fromChat())).toBe(true);

    expect(steered).toEqual(['Update']);
    expect(inbox.take()?.message).toBe('Report');
  });

  it('is not steered into a working agent while an approval or a question is open', async () => {
    let asking = true;
    const { steering, current } = listener();
    const inbox = createIdleInbox(undefined, { asksOpen: () => asking });
    const steered: ProviderMessage[] = [];
    deliveringWhenIdle(steering, inbox)?.attach(async (text) => {
      steered.push(text);
      return true;
    });

    expect(await current()?.('Update', fromChat())).toBe('later');
    expect(steered).toEqual([]);
    asking = false;
    expect(await current()?.('Update', fromChat())).toBe(true);
    expect(steered).toEqual(['Update']);
  });

  it('waits on an open card in a turn with no background inbox, and the user’s message does not', async () => {
    let asking = true;
    const { steering, current } = listener();
    const steered: ProviderMessage[] = [];
    holdingWhileAsked(steering, () => asking)?.attach(async (text) => {
      steered.push(text);
      return true;
    });

    expect(await current()?.('Update', fromChat())).toBe('later');
    expect(await current()?.('From the user')).toBe(true);
    asking = false;
    expect(await current()?.('Update', fromChat())).toBe(true);
    expect(steered).toEqual(['From the user', 'Update']);
  });
});
