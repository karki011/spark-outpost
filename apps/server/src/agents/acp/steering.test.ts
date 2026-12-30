import { describe, expect, it } from 'vitest';
import type * as acp from '@agentclientprotocol/sdk/unstable';
import type { ProviderMessage, SteerOutcome, SteerRequests } from '../../providers/provider.ts';
import { createAttachmentFolder } from './attachment-files.ts';
import { attachSteering, STEER_METHOD, steeringSupported } from './steering.ts';

function init(meta: unknown): acp.InitializeResponse {
  return { protocolVersion: 1, _meta: meta } as acp.InitializeResponse;
}

const prompt = (embeddedContext = false) => ({
  support: { image: true, embeddedContext },
  folder: createAttachmentFolder(false),
});

describe('ACP steering', () => {
  it('only steers adapters that advertise it', () => {
    expect(steeringSupported(init({ steering: { supported: true } }))).toBe(true);
    expect(steeringSupported(init({ claudeCode: { promptQueueing: true } }))).toBe(false);
    expect(steeringSupported(init(undefined))).toBe(false);
  });

  it('sends the note into the running turn and reports whether it was injected', async () => {
    const calls: unknown[] = [];
    const ctx = {
      request: (method: string, params: unknown) => {
        calls.push([method, params]);
        return Promise.resolve({ outcome: 'injected' });
      },
    } as unknown as Pick<acp.ClientContext, 'request'>;
    let send: ((text: ProviderMessage) => Promise<SteerOutcome>) | null = null;
    const steering = {
      attach: (sender: (text: ProviderMessage) => Promise<boolean>) => {
        send = sender;
        return () => undefined;
      },
    };
    attachSteering(ctx, init({ steering: { supported: true } }), 's1', steering, prompt());
    expect(await send!('Use UTC')).toBe(true);
    expect(calls).toEqual([
      [
        STEER_METHOD,
        {
          sessionId: 's1',
          prompt: [{ type: 'text', text: 'Use UTC' }],
          _meta: { steering: { idleBehavior: 'promptRequired' } },
        },
      ],
    ]);
    send = null;
    attachSteering(ctx, init(undefined), 's1', steering, prompt());
    expect(send).toBeNull();
  });

  it('steers a message from one of the chat’s own threads like the user’s own', async () => {
    const calls: string[] = [];
    const ctx = {
      request: (method: string) => {
        calls.push(method);
        return Promise.resolve({ outcome: 'injected' });
      },
    } as unknown as Pick<acp.ClientContext, 'request'>;
    let send: Parameters<SteerRequests['attach']>[0] | null = null;
    const steering: SteerRequests = {
      attach: (sender) => {
        send = sender;
        return () => undefined;
      },
    };
    attachSteering(ctx, init({ steering: { supported: true } }), 's1', steering, prompt());
    const fromThread = {
      fromChat: true,
      stored: () => undefined,
      prompted: () => true,
      promptFailed: () => undefined,
    };

    expect(await send!('Report from a thread', fromThread)).toBe(true);
    expect(calls).toEqual([STEER_METHOD]);
  });

  it('does not send a message whose turn was stopped while it waited', async () => {
    const calls: string[] = [];
    const ctx = {
      request: (method: string) => {
        calls.push(method);
        return Promise.resolve({ outcome: 'injected' });
      },
    } as unknown as Pick<acp.ClientContext, 'request'>;
    let send: ((text: ProviderMessage) => Promise<SteerOutcome>) | null = null;
    const steering = {
      attach: (sender: (text: ProviderMessage) => Promise<SteerOutcome>) => {
        send = sender;
        return () => undefined;
      },
    };
    const supported = init({ steering: { supported: true } });
    attachSteering(ctx, supported, 's1', steering, prompt(), undefined, async () => false);
    expect(await send!('Use UTC')).toBe(false);
    expect(calls).toEqual([]);
  });

  it('tells the inbox when the adapter cannot steer, so it may stop the turn to send', () => {
    const ctx = { request: () => Promise.resolve({}) } as unknown as Pick<
      acp.ClientContext,
      'request'
    >;
    let told = 0;
    const steering = {
      attach: () => () => undefined,
      cannotSteer: () => {
        told += 1;
      },
    };
    attachSteering(ctx, init({ steering: { supported: true } }), 's1', steering, prompt());
    expect(told).toBe(0);
    attachSteering(ctx, init(undefined), 's1', steering, prompt());
    expect(told).toBe(1);
  });
  it('includes screenshot bytes and file context when steering', async () => {
    const calls: unknown[] = [];
    const ctx = {
      request: (_method: string, params: unknown) => {
        calls.push(params);
        return Promise.resolve({ outcome: 'injected' });
      },
    } as unknown as Pick<acp.ClientContext, 'request'>;
    let send: ((message: ProviderMessage) => Promise<SteerOutcome>) | null = null;
    const capabilities = init({ steering: { supported: true } });
    capabilities.agentCapabilities = { promptCapabilities: { image: true, embeddedContext: true } };
    attachSteering(
      ctx,
      capabilities,
      's1',
      {
        attach(sender) {
          send = sender;
          return () => undefined;
        },
      },
      prompt(true),
    );
    expect(
      await send!({
        text: 'Check this screenshot',
        attachments: [
          {
            name: 'screen.png',
            mediaType: 'image/png',
            kind: 'image',
            data: Buffer.from('pixels'),
          },
          {
            name: 'notes.txt',
            mediaType: 'text/plain',
            kind: 'text',
            data: Buffer.from('keep the server running'),
          },
        ],
      }),
    ).toBe(true);
    expect(calls).toEqual([
      expect.objectContaining({
        prompt: expect.arrayContaining([
          expect.objectContaining({
            type: 'text',
            text: expect.stringContaining('Check this screenshot'),
          }),
          { type: 'image', data: Buffer.from('pixels').toString('base64'), mimeType: 'image/png' },
          {
            type: 'resource',
            resource: {
              uri: 'attachment:///notes.txt',
              mimeType: 'text/plain',
              text: 'keep the server running',
            },
          },
        ]),
      }),
    ]);
  });

  it('sends a message only after a mode the user just chose is applied', async () => {
    const order: string[] = [];
    const ctx = {
      request: () => {
        order.push('sent');
        return Promise.resolve({ outcome: 'injected' });
      },
    } as unknown as Pick<acp.ClientContext, 'request'>;
    let send: ((text: ProviderMessage) => Promise<SteerOutcome>) | null = null;
    const steering = {
      attach: (sender: (text: ProviderMessage) => Promise<SteerOutcome>) => {
        send = sender;
        return () => undefined;
      },
    };
    const settled = async () => {
      await Promise.resolve();
      order.push('mode applied');
    };
    attachSteering(ctx, init({ steering: { supported: true } }), 's1', steering, prompt(), {
      settled,
    });
    await send!('run it');
    expect(order).toEqual(['mode applied', 'sent']);
  });
});
