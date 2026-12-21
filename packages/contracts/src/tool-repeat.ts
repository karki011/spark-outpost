import { z } from 'zod';

export const TOOL_REPEAT_ACTIVITY = 'tool_repeat';

export const toolRepeatSchema = z.object({
  repeating: z.boolean(),
  what: z.string().max(80).optional(),
  count: z.number().int().positive().optional(),
  call: z.string().max(200).optional(),
});
export type ToolRepeat = z.infer<typeof toolRepeatSchema>;

export function toolRepeatText(repeat: ToolRepeat): string | null {
  if (!repeat.repeating || !repeat.what || !repeat.count) return null;
  return `Repeating · ${repeat.what} ${repeat.count} times`;
}
