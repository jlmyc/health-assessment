import { Prisma, type Assessment, type Subscription, type User } from '@prisma/client';
import { prisma } from '@/lib/db';
import {
  ASSESSMENT_STATUS,
  PLANS,
  SUBSCRIPTION_STATUS,
  TOTAL_STEPS,
  type ActivityLevel,
  type Gender,
  type Goal,
  type PlanId,
} from '@/lib/constants';
import { evaluateHealth, type HealthInput, type HealthResult } from '@/lib/health';

export class DomainError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'DomainError';
    this.status = status;
    this.code = code;
  }
}

const MAX_RETRIES = 8;

export interface ProgressView {
  sessionId: string;
  status: string;
  subscriptionStatus: string;
  currentStep: number;
  completedSteps: number[];
  totalSteps: number;
  canSubmit: boolean;
  answers: {
    gender: Gender | null;
    goal: Goal | null;
    age: number | null;
    heightCm: number | null;
    weightKg: number | null;
    targetWeightKg: number | null;
    activityLevel: ActivityLevel | null;
  };
  version: number;
  updatedAt: string;
}

/** 第 1..3 步增量负载（已通过 Zod 校验） */
export interface StepPatch {
  gender?: Gender;
  goal?: Goal;
  age?: number;
  heightCm?: number;
  weightKg?: number;
  targetWeightKg?: number;
  activityLevel?: ActivityLevel;
}

type UserWithRelations = User & { assessment: Assessment | null; subscription: Subscription | null };

export async function ensureSession(sessionId: string): Promise<UserWithRelations> {
  const existing = await prisma.user.findUnique({
    where: { id: sessionId },
    include: { assessment: true, subscription: true },
  });
  if (existing) {
    if (!existing.assessment) {
      const assessment = await prisma.assessment.create({ data: { userId: sessionId } });
      return { ...existing, assessment };
    }
    return existing;
  }
  try {
    const user = await prisma.user.create({
      data: {
        id: sessionId,
        assessment: { create: {} },
        subscription: { create: {} },
      },
      include: { assessment: true, subscription: true },
    });
    return user;
  } catch (error) {
    // 并发创建同一 session：唯一约束冲突后重新读取
    if (isUniqueViolation(error)) {
      const again = await prisma.user.findUnique({
        where: { id: sessionId },
        include: { assessment: true, subscription: true },
      });
      if (again?.assessment) return again;
    }
    throw error;
  }
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: string }).code === 'P2002'
  );
}

export function isStepComplete(assessment: Assessment, step: number): boolean {
  switch (step) {
    case 1:
      return assessment.gender !== null;
    case 2:
      return assessment.goal !== null;
    case 3:
      return (
        assessment.age !== null &&
        assessment.heightCm !== null &&
        assessment.weightKg !== null &&
        assessment.targetWeightKg !== null &&
        assessment.activityLevel !== null
      );
    default:
      return false;
  }
}

/** 进度由已填字段推导，而不是相信客户端传来的 step，乱序提交也能得到一致结果 */
export function deriveProgress(assessment: Assessment): { currentStep: number; completedSteps: number[] } {
  const completedSteps: number[] = [];
  for (let step = 1; step <= TOTAL_STEPS; step++) {
    if (isStepComplete(assessment, step)) completedSteps.push(step);
  }
  const firstIncomplete = [1, 2, 3].find((s) => !completedSteps.includes(s));
  const currentStep = firstIncomplete ?? TOTAL_STEPS;
  return { currentStep, completedSteps };
}

export function toProgressView(user: UserWithRelations): ProgressView {
  const a = user.assessment!;
  const { currentStep, completedSteps } = deriveProgress(a);
  return {
    sessionId: user.id,
    status: a.status,
    subscriptionStatus: user.subscriptionStatus,
    currentStep,
    completedSteps,
    totalSteps: TOTAL_STEPS,
    canSubmit: completedSteps.length === TOTAL_STEPS,
    answers: {
      gender: (a.gender as Gender | null) ?? null,
      goal: (a.goal as Goal | null) ?? null,
      age: a.age ?? null,
      heightCm: a.heightCm ?? null,
      weightKg: a.weightKg ?? null,
      targetWeightKg: a.targetWeightKg ?? null,
      activityLevel: (a.activityLevel as ActivityLevel | null) ?? null,
    },
    version: a.version,
    updatedAt: a.updatedAt.toISOString(),
  };
}

const ANSWER_FIELDS = [
  'gender',
  'goal',
  'age',
  'heightCm',
  'weightKg',
  'targetWeightKg',
  'activityLevel',
] as const;

/**
 * 增量保存：乐观锁（version）+ 冲突重试，合并补丁后写回。
 * - 幂等：补丁没有带来任何变化时直接返回，不递增 version
 * - 变更已完成的测评答案时，使旧结果失效并回到 in_progress
 */
export async function saveStep(
  sessionId: string,
  patch: StepPatch,
): Promise<{ progress: ProgressView; changed: boolean }> {
  await ensureSession(sessionId);

  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    const assessment = await prisma.assessment.findUnique({ where: { userId: sessionId } });
    if (!assessment) throw new DomainError(404, 'NOT_FOUND', '测评不存在');

    const changed = ANSWER_FIELDS.some((field) => {
      const next = patch[field];
      if (next === undefined) return false;
      return assessment[field] !== next;
    });

    if (!changed) {
      const user = await ensureSession(sessionId);
      return { progress: toProgressView(user), changed: false };
    }

    const data: Prisma.AssessmentUpdateManyMutationInput = { version: { increment: 1 } };
    for (const field of ANSWER_FIELDS) {
      if (patch[field] !== undefined) {
        (data as Record<string, unknown>)[field] = patch[field];
      }
    }
    // 合并后重新推导进度，并作废旧结果
    const merged = { ...assessment, ...patch } as Assessment;
    const { currentStep } = deriveProgress(merged);
    data.currentStep = currentStep;
    data.status = ASSESSMENT_STATUS.inProgress;
    data.bmi = null;
    data.bmiCategory = null;
    data.bmr = null;
    data.tdee = null;
    data.dailyCalories = null;
    data.weeklyRateKg = null;
    data.durationWeeks = null;
    data.targetDate = null;
    data.projectionCurve = Prisma.JsonNull;
    data.completedAt = null;
    data.resultVersion = null;

    const updated = await prisma.assessment.updateMany({
      where: { userId: sessionId, version: assessment.version },
      data,
    });
    if (updated.count === 0) continue; // 并发冲突，重读后重试

    const user = await ensureSession(sessionId);
    return { progress: toProgressView(user), changed: true };
  }

  throw new DomainError(409, 'CONCURRENT_UPDATE', '并发更新冲突，请重试');
}

export function requireCompleteAnswers(a: Assessment): HealthInput {
  const { currentStep } = deriveProgress(a);
  if (currentStep < TOTAL_STEPS || !isStepComplete(a, 3)) {
    throw new DomainError(409, 'ASSESSMENT_INCOMPLETE', '测评尚未填写完整');
  }
  return {
    gender: a.gender as Gender,
    goal: a.goal as Goal,
    age: a.age as number,
    heightCm: a.heightCm as number,
    weightKg: a.weightKg as number,
    targetWeightKg: a.targetWeightKg as number,
    activityLevel: a.activityLevel as ActivityLevel,
  };
}

/**
 * 提交并计算：同一 version 重复提交返回已存结果（幂等）。
 * 计算在事务外完成，写回时用 version 做乐观锁。
 */
export async function submitAssessment(
  sessionId: string,
  now: Date = new Date(),
): Promise<{ result: HealthResult; cached: boolean }> {
  await ensureSession(sessionId);

  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    const assessment = await prisma.assessment.findUnique({ where: { userId: sessionId } });
    if (!assessment) throw new DomainError(404, 'NOT_FOUND', '测评不存在');

    const input = requireCompleteAnswers(assessment);

    if (
      assessment.status === ASSESSMENT_STATUS.completed &&
      assessment.resultVersion === assessment.version &&
      assessment.bmi !== null
    ) {
      return { result: toResultFromRow(assessment), cached: true };
    }

    let result: HealthResult;
    try {
      result = evaluateHealth(input, now);
    } catch (error) {
      if (error instanceof Error && 'code' in error) {
        throw new DomainError(422, (error as { code: string }).code, error.message);
      }
      throw error;
    }

    const updated = await prisma.assessment.updateMany({
      where: { userId: sessionId, version: assessment.version },
      data: {
        bmi: result.bmi,
        bmiCategory: result.bmiCategory,
        bmr: result.bmr,
        tdee: result.tdee,
        dailyCalories: result.dailyCalories,
        weeklyRateKg: result.weeklyRateKg,
        durationWeeks: result.durationWeeks,
        targetDate: new Date(result.targetDate),
        projectionCurve: result.projectionCurve as unknown as Prisma.InputJsonValue,
        status: ASSESSMENT_STATUS.completed,
        completedAt: now,
        resultVersion: assessment.version,
        currentStep: TOTAL_STEPS,
      },
    });
    if (updated.count === 0) continue; // 计算期间答案被修改，重读重算

    return { result, cached: false };
  }

  throw new DomainError(409, 'CONCURRENT_UPDATE', '并发更新冲突，请重试');
}

export function toResultFromRow(a: Assessment): HealthResult {
  return {
    bmi: a.bmi as number,
    bmiCategory: a.bmiCategory as string,
    bmr: a.bmr as number,
    tdee: a.tdee as number,
    dailyCalories: a.dailyCalories as number,
    weeklyRateKg: a.weeklyRateKg as number,
    durationWeeks: a.durationWeeks as number,
    targetDate: (a.targetDate as Date).toISOString(),
    projectionCurve: (a.projectionCurve as unknown as HealthResult['projectionCurve']) ?? [],
    formula: 'BMI; Mifflin-St Jeor BMR; activity-factor TDEE; -500/+300 kcal adjustment',
  };
}

export interface FullResultResponse {
  sessionId: string;
  subscriptionStatus: string;
  locked: false;
  result: HealthResult;
}

export interface RedactedResultResponse {
  sessionId: string;
  subscriptionStatus: string;
  locked: true;
  result: {
    bmi: number;
    bmiCategory: string;
    bmr: number;
    dailyCalories: number;
  };
  lockedFields: string[];
  paywall: { message: string; priceCents: number; plan: PlanId };
}

/** 结果页：会员完整，非会员仅脱敏字段，受保护字段不出现在响应中 */
export async function getResult(
  sessionId: string,
): Promise<FullResultResponse | RedactedResultResponse> {
  const user = await prisma.user.findUnique({
    where: { id: sessionId },
    include: { assessment: true, subscription: true },
  });
  if (!user || !user.assessment) throw new DomainError(404, 'NOT_FOUND', '会话不存在');
  const a = user.assessment;
  if (a.status !== ASSESSMENT_STATUS.completed || a.bmi === null) {
    throw new DomainError(409, 'ASSESSMENT_INCOMPLETE', '测评尚未完成，请先提交');
  }

  const isActive = user.subscriptionStatus === SUBSCRIPTION_STATUS.active;
  if (isActive) {
    return {
      sessionId: user.id,
      subscriptionStatus: user.subscriptionStatus,
      locked: false,
      result: toResultFromRow(a),
    };
  }

  return {
    sessionId: user.id,
    subscriptionStatus: user.subscriptionStatus,
    locked: true,
    result: {
      bmi: a.bmi,
      bmiCategory: a.bmiCategory as string,
      bmr: a.bmr as number,
      dailyCalories: a.dailyCalories as number,
    },
    lockedFields: ['每日总消耗', '每周变化速率', '预计周期', '目标日期', '体重预测曲线'],
    paywall: {
      message: '解锁完整健康评估报告，查看每周体重预测曲线与目标日期',
      priceCents: PLANS.monthly.priceCents,
      plan: 'monthly',
    },  };
}

export interface PayResult {
  sessionId: string;
  subscriptionStatus: string;
  plan: string;
  paidAt: string;
  paymentRef: string | null;
  alreadyPaid: boolean;
}

/**
 * 模拟支付回调：同一事务内更新 Subscription 与 User.subscriptionStatus。
 * 幂等：已激活时重复调用不改变 paidAt。
 */
export async function pay(
  sessionId: string,
  options: { plan?: PlanId; paymentRef?: string } = {},
): Promise<PayResult> {
  await ensureSession(sessionId);
  const plan = options.plan ?? 'monthly';

  return prisma.$transaction(async (tx) => {
    const user = await tx.user.findUnique({
      where: { id: sessionId },
      include: { subscription: true },
    });
    if (!user) throw new DomainError(404, 'NOT_FOUND', '会话不存在');

    const existing = user.subscription;
    if (existing?.status === SUBSCRIPTION_STATUS.active && user.subscriptionStatus === SUBSCRIPTION_STATUS.active) {
      return {
        sessionId,
        subscriptionStatus: SUBSCRIPTION_STATUS.active,
        plan: existing.plan ?? plan,
        paidAt: (existing.paidAt as Date).toISOString(),
        paymentRef: existing.paymentRef,
        alreadyPaid: true,
      };
    }

    const paidAt = new Date();
    const paymentRef = options.paymentRef ?? `mock_${paidAt.getTime()}`;
    const subscription = await tx.subscription.upsert({
      where: { userId: sessionId },
      create: {
        userId: sessionId,
        status: SUBSCRIPTION_STATUS.active,
        plan,
        paidAt,
        paymentRef,
      },
      update: {
        status: SUBSCRIPTION_STATUS.active,
        plan,
        paidAt,
        paymentRef,
      },
    });
    await tx.user.update({
      where: { id: sessionId },
      data: { subscriptionStatus: SUBSCRIPTION_STATUS.active },
    });

    return {
      sessionId,
      subscriptionStatus: SUBSCRIPTION_STATUS.active,
      plan: subscription.plan ?? plan,
      paidAt: paidAt.toISOString(),
      paymentRef: subscription.paymentRef,
      alreadyPaid: false,
    };
  });
}
