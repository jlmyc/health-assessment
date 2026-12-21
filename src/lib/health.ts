import { ACTIVITY_FACTORS, GENDERS, LIMITS, type ActivityLevel, type Gender, type Goal } from '@/lib/constants';

export interface HealthInput {
  gender: Gender;
  goal: Goal;
  age: number;
  heightCm: number;
  weightKg: number;
  targetWeightKg: number;
  activityLevel: ActivityLevel;
}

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
  /** 供前端展示的算法口径说明 */
  formula: string;
}

export class HealthInputError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'HealthInputError';
    this.code = code;
  }
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const round0 = (n: number) => Math.round(n);

export function bmiCategory(bmi: number): string {
  if (bmi < 18.5) return 'underweight';
  if (bmi < 24) return 'normal';
  if (bmi < 28) return 'overweight';
  return 'obese';
}

/**
 * 校验组合约束（跨字段），单字段范围已在 Zod 层校验。
 * 这里只做与目标体重合理性相关的规则，抛出 HealthInputError。
 */
export function validateHealthInput(input: HealthInput): void {
  const { gender, goal, age, heightCm, weightKg, targetWeightKg } = input;
  const checkFinite = (v: number, name: string) => {
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      throw new HealthInputError('INVALID_NUMBER', `${name} 必须是有限数字`);
    }
  };
  checkFinite(age, 'age');
  checkFinite(heightCm, 'heightCm');
  checkFinite(weightKg, 'weightKg');
  checkFinite(targetWeightKg, 'targetWeightKg');

  if (!Number.isInteger(age) || age < LIMITS.age.min || age > LIMITS.age.max) {
    throw new HealthInputError('AGE_OUT_OF_RANGE', `年龄需为 ${LIMITS.age.min}-${LIMITS.age.max} 的整数`);
  }
  if (heightCm < LIMITS.heightCm.min || heightCm > LIMITS.heightCm.max) {
    throw new HealthInputError('HEIGHT_OUT_OF_RANGE', `身高需在 ${LIMITS.heightCm.min}-${LIMITS.heightCm.max} cm 之间`);
  }
  if (weightKg < LIMITS.weightKg.min || weightKg > LIMITS.weightKg.max) {
    throw new HealthInputError('WEIGHT_OUT_OF_RANGE', `体重需在 ${LIMITS.weightKg.min}-${LIMITS.weightKg.max} kg 之间`);
  }
  if (targetWeightKg < LIMITS.targetWeightKg.min || targetWeightKg > LIMITS.targetWeightKg.max) {
    throw new HealthInputError('TARGET_WEIGHT_OUT_OF_RANGE', `目标体重需在 ${LIMITS.targetWeightKg.min}-${LIMITS.targetWeightKg.max} kg 之间`);
  }
  if (!GENDERS.includes(gender)) {
    throw new HealthInputError('INVALID_GENDER', '性别取值非法');
  }

  const heightM = heightCm / 100;
  const targetBmi = targetWeightKg / (heightM * heightM);
  if (targetBmi < LIMITS.targetBmi.min || targetBmi > LIMITS.targetBmi.max) {
    throw new HealthInputError(
      'TARGET_BMI_OUT_OF_RANGE',
      `目标体重对应的 BMI（${round1(targetBmi)}）超出合理范围 ${LIMITS.targetBmi.min}-${LIMITS.targetBmi.max}`,
    );
  }

  if (goal === 'lose_weight') {
    if (targetWeightKg >= weightKg) {
      throw new HealthInputError('TARGET_WEIGHT_UNREASONABLE', '减重目标体重必须小于当前体重');
    }
    if (targetBmi < LIMITS.loseTargetBmiMin) {
      throw new HealthInputError('TARGET_BMI_TOO_LOW', `减重目标 BMI 不应低于 ${LIMITS.loseTargetBmiMin}`);
    }
  } else if (goal === 'gain_weight') {
    if (targetWeightKg <= weightKg) {
      throw new HealthInputError('TARGET_WEIGHT_UNREASONABLE', '增重目标体重必须大于当前体重');
    }
    if (targetBmi > LIMITS.gainTargetBmiMax) {
      throw new HealthInputError('TARGET_BMI_TOO_HIGH', `增重目标 BMI 不应高于 ${LIMITS.gainTargetBmiMax}`);
    }
  } else {
    if (Math.abs(targetWeightKg - weightKg) > LIMITS.maintainToleranceKg) {
      throw new HealthInputError('TARGET_WEIGHT_UNREASONABLE', `维持体重的目标与当前体重相差不应超过 ${LIMITS.maintainToleranceKg} kg`);
    }
  }
}

/**
 * 健康评估算法：
 * - BMI = kg / m^2
 * - BMR（Mifflin-St Jeor）：男 10w + 6.25h - 5a + 5；女 10w + 6.25h - 5a - 161
 * - TDEE = BMR × 活动系数
 * - 建议摄入：减重 -500 kcal，增重 +300 kcal，维持 = TDEE；不低于性别最低摄入
 * - 每周变化速率：减重 0.5 kg/周，增重 0.25 kg/周，维持 0
 * - 目标日期 = 今天 + 周数 × 7 天；预测曲线为按周线性插值（含起点）
 */
export function evaluateHealth(input: HealthInput, now: Date = new Date()): HealthResult {
  validateHealthInput(input);

  const { gender, goal, age, heightCm, weightKg, targetWeightKg, activityLevel } = input;

  const heightM = heightCm / 100;
  const bmi = round1(weightKg / (heightM * heightM));

  const bmrRaw =
    10 * weightKg + 6.25 * heightCm - 5 * age + (gender === 'male' ? 5 : -161);
  const bmr = round0(bmrRaw);
  const tdee = round0(bmrRaw * ACTIVITY_FACTORS[activityLevel]);

  const minCalories = LIMITS.minCalories[gender];
  let dailyCaloriesRaw: number;
  let weeklyRateKg: number;

  if (goal === 'lose_weight') {
    dailyCaloriesRaw = tdee - 500;
    weeklyRateKg = 0.5;
  } else if (goal === 'gain_weight') {
    dailyCaloriesRaw = tdee + 300;
    weeklyRateKg = 0.25;
  } else {
    dailyCaloriesRaw = tdee;
    weeklyRateKg = 0;
  }
  const dailyCalories = round0(Math.max(dailyCaloriesRaw, minCalories));

  const diff = Math.abs(targetWeightKg - weightKg);
  let durationWeeks: number;
  if (weeklyRateKg === 0) {
    durationWeeks = 0;
  } else {
    durationWeeks = Math.ceil(diff / weeklyRateKg);
  }
  if (durationWeeks > LIMITS.maxDurationWeeks) {
    throw new HealthInputError(
      'DURATION_TOO_LONG',
      `按当前速率需要 ${durationWeeks} 周，超过上限 ${LIMITS.maxDurationWeeks} 周`,
    );
  }

  const targetDate = new Date(now.getTime() + durationWeeks * 7 * 24 * 60 * 60 * 1000);
  const curve: ProjectionPoint[] = [];
  if (durationWeeks === 0) {
    curve.push({ week: 0, weightKg: round1(weightKg), date: now.toISOString() });
  } else {
    for (let week = 0; week <= durationWeeks; week++) {
      const ratio = week / durationWeeks;
      const w = weightKg + (targetWeightKg - weightKg) * ratio;
      curve.push({
        week,
        weightKg: round1(w),
        date: new Date(now.getTime() + week * 7 * 24 * 60 * 60 * 1000).toISOString(),
      });
    }
    // 保证终点精确等于目标体重
    curve[curve.length - 1].weightKg = round1(targetWeightKg);
  }

  return {
    bmi,
    bmiCategory: bmiCategory(bmi),
    bmr,
    tdee,
    dailyCalories,
    weeklyRateKg,
    durationWeeks,
    targetDate: targetDate.toISOString(),
    projectionCurve: curve,
    formula: 'BMI; Mifflin-St Jeor BMR; activity-factor TDEE; -500/+300 kcal adjustment',
  };
}
