export interface ProjectionPoint {
  week: number;
  weightKg: number;
  date: string;
}

export interface HealthResult {
  bmi: number;
  bmiCategory: string;
  bmr: number;
  tdee: number;
  dailyCalories: number;
  weeklyRateKg: number;
  durationWeeks: number;
  targetDate: string;
  projectionCurve: ProjectionPoint[];
  formula: string;
}

export interface ProgressView {
  sessionId: string;
  status: string;
  subscriptionStatus: string;
  currentStep: number;
  completedSteps: number[];
  totalSteps: number;
  canSubmit: boolean;
  answers: {
    gender: 'male' | 'female' | null;
    goal: 'lose_weight' | 'maintain_weight' | 'gain_weight' | null;
    age: number | null;
    heightCm: number | null;
    weightKg: number | null;
    targetWeightKg: number | null;
    activityLevel: 'sedentary' | 'light' | 'moderate' | 'active' | 'very_active' | null;
  };
  version: number;
  updatedAt: string;
}

export interface FullResult {
  sessionId: string;
  subscriptionStatus: string;
  locked: false;
  result: HealthResult;
}

export interface RedactedResult {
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
  paywall: { message: string; priceCents: number; plan: string };
}

export type ResultPayload = FullResult | RedactedResult;

export const BMI_LABELS: Record<string, string> = {
  underweight: '偏瘦',
  normal: '正常',
  overweight: '偏重',
  obese: '肥胖',
};

export const ACTIVITY_LABELS: Record<string, { title: string; desc: string }> = {
  sedentary: { title: '久坐不动', desc: '办公室工作，几乎不运动' },
  light: { title: '轻度活动', desc: '每周运动 1–2 次' },
  moderate: { title: '中度活动', desc: '每周运动 3–4 次' },
  active: { title: '积极活动', desc: '每周运动 5–6 次' },
  very_active: { title: '高强度', desc: '每天训练或体力工作' },
};

export function formatDate(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()} 年 ${d.getMonth() + 1} 月 ${d.getDate()} 日`;
}
