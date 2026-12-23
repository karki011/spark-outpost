import { z } from 'zod';

export const databaseWriteSchema = z.object({
  action: z.literal('db_write'),
  sql: z.string().min(1).max(2048),
  rows: z
    .array(
      z.object({
        id: z.uuid(),
        field: z.string(),
        before: z.string().nullable(),
        after: z.string().nullable(),
        version: z.string(),
      }),
    )
    .min(1)
    .max(10),
});
export const databaseWriteLabels = {
  db_write: {
    question: 'Apply these database changes?',
    confirm: 'Approve once',
    doing: 'Applying database changes…',
  },
};
