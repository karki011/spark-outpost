import { z } from 'zod';
import { delegationTierSchema } from './delegation-tiers.ts';
import { providerIdSchema } from './provider-ids.ts';

export const SPARK_ASSIGNMENTS_MAX = 20;

export const sparkAssignmentSchema = z
  .object({
    sparkId: z.uuid(),
    name: z.string().max(100),
    provider: providerIdSchema.optional(),
    acpAgentId: z.uuid().optional(),
    tier: delegationTierSchema.optional(),
    model: z.string().trim().min(1).max(200).optional(),
    effort: z.string().trim().min(1).max(40).optional(),
  })
  .refine(
    (assignment) =>
      assignment.tier !== undefined ||
      assignment.model !== undefined ||
      assignment.provider !== undefined,
    { message: 'An assignment needs an agent, a tier or a model.' },
  );
export type SparkAssignment = z.infer<typeof sparkAssignmentSchema>;

export const sparkAssignmentsSchema = z.array(sparkAssignmentSchema).max(SPARK_ASSIGNMENTS_MAX);

export const sparkAssignedSchema = z.union([
  delegationTierSchema,
  z.literal('model'),
  z.literal('agent'),
]);
export type SparkAssigned = z.infer<typeof sparkAssignedSchema>;
