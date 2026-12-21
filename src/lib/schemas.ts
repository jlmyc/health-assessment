import { z } from 'zod';
import {
  ACTIVITY_LEVELS,
  GENDERS,
  GOALS,
  LIMITS,
  TOTAL_STEPS,
} from '@/lib/constants';

const finiteNumber = z.number().finite('必须是有限数字');

export const profileSchema = z.object({
  gender: z.enum(GENDERS),
});

export const goalSchema = z.object({
  goal: z.enum(GOALS),
});

export const bodySchema = z.object({
  age: finiteNumber.int('年龄必须是整数').min(LIMITS.age.min).max(LIMITS.age.max),
  heightCm: finiteNumber.min(LIMITS.heightCm.min).max(LIMITS.heightCm.max),
  weightKg: finiteNumber.min(LIMITS.weightKg.min).max(LIMITS.weightKg.max),
  targetWeightKg: finiteNumber.min(LIMITS.targetWeightKg.min).max(LIMITS.targetWeightKg.max),
  activityLevel: z.enum(ACTIVITY_LEVELS),
});

/** 第 1..3 步的增量更新负载。所有字段均可选，但至少一个。 */
export const stepPayloadSchema = z
  .object({
    gender: profileSchema.shape.gender.optional(),
    goal: goalSchema.shape.goal.optional(),
    age: bodySchema.shape.age.optional(),
    heightCm: bodySchema.shape.heightCm.optional(),
    weightKg: bodySchema.shape.weightKg.optional(),
    targetWeightKg: bodySchema.shape.targetWeightKg.optional(),
    activityLevel: bodySchema.shape.activityLevel.optional(),
    step: z.number().int().min(1).max(TOTAL_STEPS).optional(),
  })
  .strict()
  .refine(
    (v) => Object.keys(v).filter((k) => k !== 'step').length > 0,
    { message: '至少提供一个要保存的字段' },
  );

export type StepPayload = z.infer<typeof stepPayloadSchema>;
export type ProfileInput = z.infer<typeof profileSchema>;
export type GoalInput = z.infer<typeof goalSchema>;
export type BodyInput = z.infer<typeof bodySchema>;

export const paymentSchema = z
  .object({
    sessionId: z.string().min(1).max(64).optional(),
    plan: z.enum(['monthly', 'annual']).optional(),
    paymentRef: z.string().min(1).max(128).optional(),
  })
  .strict();

export type PaymentInput = z.infer<typeof paymentSchema>;

/** 把 ZodError 转成稳定的错误体 */
export function zodErrorMessage(error: z.ZodError): string {
  return error.issues
    .map((i) => (i.path.length ? `${i.path.join('.')}: ${i.message}` : i.message))
    .join('; ');
}
