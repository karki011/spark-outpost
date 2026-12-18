import { z } from 'zod';

export const SLACKCLI_VERSION = '0.21.0';
export const SLACKCLI_SIGN_IN_COMMAND = 'slackcli auth login-auto';

export const slackcliAccountSchema = z.object({
  status: z.enum(['ok', 'auth_failed', 'unreachable']),
  workspace: z.string().nullable(),
  user: z.string().nullable(),
});
export type SlackcliAccount = z.infer<typeof slackcliAccountSchema>;

export const slackcliWorkspaceSchema = z.object({
  name: z.string(),
  isDefault: z.boolean(),
});
export type SlackcliWorkspace = z.infer<typeof slackcliWorkspaceSchema>;

export const slackcliStatusSchema = z.object({
  path: z.string().nullable(),
  installedBySpark: z.boolean(),
  installable: z.boolean(),
  version: z.string(),
  installedVersion: z.string().nullable(),
  updateAvailable: z.boolean(),
  signingIn: z.boolean(),
  signInFailed: z.boolean(),
  account: slackcliAccountSchema.nullable(),
  workspaces: z.array(slackcliWorkspaceSchema),
});
export type SlackcliStatus = z.infer<typeof slackcliStatusSchema>;
