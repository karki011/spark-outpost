import { z } from 'zod';

export const DEPLOYMENT_META_NAME = 'spark-deployment';

export const hostedMeSchema = z.object({
  email: z.string().nullable(),
  name: z.string().nullable(),
  role: z.enum(['admin', 'member']).nullable(),
  sparkName: z.string(),
});

export type HostedMe = z.infer<typeof hostedMeSchema>;
