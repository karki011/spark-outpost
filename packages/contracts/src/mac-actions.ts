import { z } from 'zod';
import { macDraftSchema, macRefSchema } from './mac-control-helper.ts';

const macApp = {
  app: z.string().max(200),
  bundleId: z.string().max(200),
};
export const macUseAppActionSchema = z.object({
  action: z.literal('mac_use_app'),
  pilotIntent: z.enum(['open_app', 'read_app']).optional(),
  pilot: z.literal(true).optional(),
  ...macApp,
  first: z.string().max(300),
});
export type MacUseAppAction = z.infer<typeof macUseAppActionSchema>;
export const macActActionSchema = z.object({
  action: z.literal('mac_act'),
  ...macApp,
  did: z.string().max(300),
});
export type MacActAction = z.infer<typeof macActActionSchema>;
export const macPressActionSchema = z.object({
  action: z.literal('mac_press'),
  pilot: z.literal(true).optional(),
  ...macApp,
  what: z.string().max(300),
  window: z.string().max(300).nullable(),
});
export type MacPressAction = z.infer<typeof macPressActionSchema>;
export const macDraftActionSchema = z.object({
  action: z.literal('mac_draft'),
  pilot: z.literal(true),
  app: macApp.app,
  bundleId: macDraftSchema.shape.bundleId,
  window: macDraftSchema.shape.windowTitle,
  ref: macRefSchema,
  text: macDraftSchema.shape.text,
});
export type MacDraftAction = z.infer<typeof macDraftActionSchema>;
export type MacAction = MacDraftAction | MacUseAppAction | MacActAction | MacPressAction;

const MAC_ACTIONS: ReadonlySet<string> = new Set([
  'mac_use_app',
  'mac_act',
  'mac_press',
  'mac_draft',
]);

export function isMacAction(action: string): action is MacAction['action'] {
  return MAC_ACTIONS.has(action);
}
