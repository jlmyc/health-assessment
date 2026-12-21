export const GENDERS = ['male', 'female'] as const;
export type Gender = (typeof GENDERS)[number];

export const GOALS = ['lose_weight', 'maintain_weight', 'gain_weight'] as const;
export type Goal = (typeof GOALS)[number];

export const ACTIVITY_LEVELS = ['sedentary', 'light', 'moderate', 'active', 'very_active'] as const;
export type ActivityLevel = (typeof ACTIVITY_LEVELS)[number];

export const ACTIVITY_FACTORS: Record<ActivityLevel, number> = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  active: 1.725,
  very_active: 1.9,
};

export const LIMITS = {
  age: { min: 14, max: 100 },
  heightCm: { min: 100, max: 250 },
  weightKg: { min: 25, max: 350 },
  targetWeightKg: { min: 25, max: 350 },
  targetBmi: { min: 15, max: 50 },
  loseTargetBmiMin: 18.5,
  gainTargetBmiMax: 40,
  maintainToleranceKg: 1,
  maxDurationWeeks: 156,
  minCalories: { male: 1500, female: 1200 },
} as const;

export const TOTAL_STEPS = 3;
export const SUBMIT_STEP = 4;

export const SUBSCRIPTION_STATUS = {
  inactive: 'inactive',
  active: 'active',
} as const;

export const ASSESSMENT_STATUS = {
  inProgress: 'in_progress',
  completed: 'completed',
} as const;

export const SESSION_COOKIE = 'ha_sid';
export const SESSION_HEADER = 'x-session-id';

export const PLANS = {
  monthly: { id: 'monthly', priceCents: 3900, label: '月度会员' },
  annual: { id: 'annual', priceCents: 19900, label: '年度会员' },
} as const;
export type PlanId = keyof typeof PLANS;
