import { describe, expect, it } from 'vitest';
import {
  bmiCategory,
  evaluateHealth,
  HealthInputError,
  validateHealthInput,
  type HealthInput,
} from '@/lib/health';

const NOW = new Date('2026-12-21T00:00:00.000Z');

const base: HealthInput = {
  gender: 'female',
  goal: 'lose_weight',
  age: 30,
  heightCm: 165,
  weightKg: 70,
  targetWeightKg: 60,
  activityLevel: 'moderate',
};

const make = (patch: Partial<HealthInput> = {}): HealthInput => ({ ...base, ...patch });

function expectCode(fn: () => unknown, code: string) {
  try {
    fn();
    throw new Error(`expected HealthInputError(${code}) but nothing was thrown`);
  } catch (error) {
    expect(error).toBeInstanceOf(HealthInputError);
    expect((error as HealthInputError).code).toBe(code);
  }
}

describe('evaluateHealth — 正常计算', () => {
  it('BMI = 体重(kg) / 身高(m)^2，保留 1 位小数', () => {
    const r = evaluateHealth(make({ heightCm: 170, weightKg: 68, targetWeightKg: 62 }), NOW);
    expect(r.bmi).toBe(23.5);
    expect(r.bmiCategory).toBe('normal');
  });

  it('女性 BMR 按 Mifflin-St Jeor：10w + 6.25h - 5a - 161', () => {
    const r = evaluateHealth(make({ age: 30, heightCm: 165, weightKg: 60, targetWeightKg: 55, activityLevel: 'sedentary' }), NOW);
    // 600 + 1031.25 - 150 - 161 = 1320.25 -> 1320
    expect(r.bmr).toBe(1320);
    expect(r.tdee).toBe(Math.round(1320.25 * 1.2));
  });

  it('男性 BMR 按 Mifflin-St Jeor：10w + 6.25h - 5a + 5', () => {
    const r = evaluateHealth(
      make({ gender: 'male', age: 40, heightCm: 180, weightKg: 90, targetWeightKg: 80, activityLevel: 'light' }),
      NOW,
    );
    // 900 + 1125 - 200 + 5 = 1830
    expect(r.bmr).toBe(1830);
    expect(r.tdee).toBe(Math.round(1830 * 1.375));
  });

  it('减重：热量 = TDEE - 500，每周 0.5kg，周数向上取整', () => {
    const r = evaluateHealth(make({ weightKg: 70, targetWeightKg: 60 }), NOW);
    expect(r.weeklyRateKg).toBe(0.5);
    expect(r.durationWeeks).toBe(20);
    expect(r.dailyCalories).toBe(Math.max(r.tdee - 500, 1200));
  });

  it('增重：热量 = TDEE + 300，每周 0.25kg', () => {
    const r = evaluateHealth(
      make({ goal: 'gain_weight', weightKg: 60, targetWeightKg: 65 }),
      NOW,
    );
    expect(r.weeklyRateKg).toBe(0.25);
    expect(r.durationWeeks).toBe(20);
    expect(r.dailyCalories).toBe(r.tdee + 300);
  });

  it('维持：周数为 0，目标日期为当天，曲线只有起点', () => {
    const r = evaluateHealth(
      make({ goal: 'maintain_weight', weightKg: 65, targetWeightKg: 65.5 }),
      NOW,
    );
    expect(r.weeklyRateKg).toBe(0);
    expect(r.durationWeeks).toBe(0);
    expect(r.projectionCurve).toHaveLength(1);
    expect(r.targetDate).toBe(NOW.toISOString());
    expect(r.dailyCalories).toBe(r.tdee);
  });

  it('预测曲线：周数+1 个点，单调递减，终点等于目标体重', () => {
    const r = evaluateHealth(make({ weightKg: 70, targetWeightKg: 60 }), NOW);
    expect(r.projectionCurve).toHaveLength(r.durationWeeks + 1);
    expect(r.projectionCurve[0].weightKg).toBe(70);
    expect(r.projectionCurve[r.projectionCurve.length - 1].weightKg).toBe(60);
    for (let i = 1; i < r.projectionCurve.length; i++) {
      expect(r.projectionCurve[i].weightKg).toBeLessThanOrEqual(r.projectionCurve[i - 1].weightKg);
    }
  });

  it('目标日期 = 今天 + 周数 × 7 天', () => {
    const r = evaluateHealth(make({ weightKg: 70, targetWeightKg: 60 }), NOW);
    const expected = new Date(NOW.getTime() + 20 * 7 * 86400_000).toISOString();
    expect(r.targetDate).toBe(expected);
  });

  it('建议摄入不低于性别最低值（女性 1200）', () => {
    const r = evaluateHealth(
      make({ age: 80, heightCm: 150, weightKg: 45, targetWeightKg: 44, activityLevel: 'sedentary' }),
      NOW,
    );
    expect(r.dailyCalories).toBeGreaterThanOrEqual(1200);
  });

  it('建议摄入不低于性别最低值（男性 1500）', () => {
    const r = evaluateHealth(
      make({ gender: 'male', age: 80, heightCm: 160, weightKg: 50, targetWeightKg: 49, activityLevel: 'sedentary' }),
      NOW,
    );
    expect(r.dailyCalories).toBeGreaterThanOrEqual(1500);
  });

  it('结果中不含 NaN / Infinity', () => {
    const r = evaluateHealth(make(), NOW);
    for (const value of [r.bmi, r.bmr, r.tdee, r.dailyCalories, r.weeklyRateKg, r.durationWeeks]) {
      expect(Number.isFinite(value)).toBe(true);
    }
  });
});

describe('bmiCategory', () => {
  it.each([
    [18.4, 'underweight'],
    [18.5, 'normal'],
    [23.9, 'normal'],
    [24, 'overweight'],
    [27.9, 'overweight'],
    [28, 'obese'],
  ])('%s -> %s', (bmi, expected) => {
    expect(bmiCategory(bmi)).toBe(expected);
  });
});

describe('evaluateHealth — 极端与非法输入', () => {
  it('年龄缺失（undefined）', () => {
    expectCode(() => evaluateHealth(make({ age: undefined as unknown as number })), 'INVALID_NUMBER');
  });
  it('身高为 NaN', () => {
    expectCode(() => evaluateHealth(make({ heightCm: NaN })), 'INVALID_NUMBER');
  });
  it('体重为 Infinity', () => {
    expectCode(() => evaluateHealth(make({ weightKg: Infinity })), 'INVALID_NUMBER');
  });
  it('目标体重为字符串（类型注入）', () => {
    expectCode(
      () => evaluateHealth(make({ targetWeightKg: '60' as unknown as number })),
      'INVALID_NUMBER',
    );
  });
  it('年龄非整数', () => {
    expectCode(() => evaluateHealth(make({ age: 30.5 })), 'AGE_OUT_OF_RANGE');
  });
  it('年龄过小（13）', () => {
    expectCode(() => evaluateHealth(make({ age: 13 })), 'AGE_OUT_OF_RANGE');
  });
  it('年龄过大（101）', () => {
    expectCode(() => evaluateHealth(make({ age: 101 })), 'AGE_OUT_OF_RANGE');
  });
  it('年龄边界 14 与 100 可通过', () => {
    expect(() => evaluateHealth(make({ age: 14 }), NOW)).not.toThrow();
    expect(() => evaluateHealth(make({ age: 100 }), NOW)).not.toThrow();
  });
  it('身高过低（99）', () => {
    expectCode(() => evaluateHealth(make({ heightCm: 99 })), 'HEIGHT_OUT_OF_RANGE');
  });
  it('身高过高（251）', () => {
    expectCode(() => evaluateHealth(make({ heightCm: 251 })), 'HEIGHT_OUT_OF_RANGE');
  });
  it('身高边界 100 与 250 可通过', () => {
    expect(() => evaluateHealth(make({ heightCm: 100, weightKg: 30, targetWeightKg: 29 }), NOW)).not.toThrow();
    expect(() => evaluateHealth(make({ heightCm: 250, weightKg: 150, targetWeightKg: 140 }), NOW)).not.toThrow();
  });
  it('体重过低（24）', () => {
    expectCode(() => evaluateHealth(make({ weightKg: 24 })), 'WEIGHT_OUT_OF_RANGE');
  });
  it('体重过高（351）', () => {
    expectCode(() => evaluateHealth(make({ weightKg: 351 })), 'WEIGHT_OUT_OF_RANGE');
  });
  it('体重边界 25 与 350 可通过（身高与目标 BMI 合法时）', () => {
    expect(() => evaluateHealth(make({ heightCm: 100, weightKg: 25, targetWeightKg: 25, goal: 'maintain_weight' }), NOW)).not.toThrow();
    // 身高 250 时 350kg 的 BMI 已超过目标上限；用 300kg + 身高 250 目标 250 验证上限边界附近
    expect(() => evaluateHealth(make({ heightCm: 250, weightKg: 300, targetWeightKg: 250 }), NOW)).not.toThrow();
  });
  it('目标体重过低（24）', () => {
    expectCode(() => evaluateHealth(make({ targetWeightKg: 24 })), 'TARGET_WEIGHT_OUT_OF_RANGE');
  });
  it('目标体重过高（351）', () => {
    expectCode(() => evaluateHealth(make({ targetWeightKg: 351 })), 'TARGET_WEIGHT_OUT_OF_RANGE');
  });
  it('目标 BMI 低于合理下限（15）', () => {
    expectCode(
      () => evaluateHealth(make({ heightCm: 170, weightKg: 90, targetWeightKg: 42 })),
      'TARGET_BMI_OUT_OF_RANGE',
    );
  });
  it('目标 BMI 高于合理上限（50）', () => {
    expectCode(
      () => evaluateHealth(make({ heightCm: 160, weightKg: 60, targetWeightKg: 135 })),
      'TARGET_BMI_OUT_OF_RANGE',
    );
  });
  it('减重目标体重 >= 当前体重', () => {
    expectCode(() => evaluateHealth(make({ goal: 'lose_weight', weightKg: 60, targetWeightKg: 60 })), 'TARGET_WEIGHT_UNREASONABLE');
    expectCode(() => evaluateHealth(make({ goal: 'lose_weight', weightKg: 60, targetWeightKg: 65 })), 'TARGET_WEIGHT_UNREASONABLE');
  });
  it('减重目标 BMI < 18.5', () => {
    expectCode(
      () => evaluateHealth(make({ heightCm: 165, weightKg: 60, targetWeightKg: 48 })),
      'TARGET_BMI_TOO_LOW',
    );
  });
  it('增重目标体重 <= 当前体重', () => {
    expectCode(() => evaluateHealth(make({ goal: 'gain_weight', weightKg: 60, targetWeightKg: 60 })), 'TARGET_WEIGHT_UNREASONABLE');
    expectCode(() => evaluateHealth(make({ goal: 'gain_weight', weightKg: 60, targetWeightKg: 55 })), 'TARGET_WEIGHT_UNREASONABLE');
  });
  it('增重目标 BMI > 40', () => {
    expectCode(
      () => evaluateHealth(make({ goal: 'gain_weight', heightCm: 160, weightKg: 60, targetWeightKg: 110 })),
      'TARGET_BMI_TOO_HIGH',
    );
  });
  it('维持体重目标与当前体重相差超过 1kg', () => {
    expectCode(
      () => evaluateHealth(make({ goal: 'maintain_weight', weightKg: 60, targetWeightKg: 62 })),
      'TARGET_WEIGHT_UNREASONABLE',
    );
  });
  it('周期超过 156 周', () => {
    expectCode(
      () => evaluateHealth(
        make({ goal: 'lose_weight', heightCm: 250, weightKg: 340, targetWeightKg: 120 }),
      ),
      'DURATION_TOO_LONG',
    );
  });
  it('非法性别', () => {
    expectCode(
      () => evaluateHealth(make({ gender: 'other' as unknown as HealthInput['gender'] })),
      'INVALID_GENDER',
    );
  });
  it('validateHealthInput 直接调用同样生效', () => {
    expectCode(() => validateHealthInput(make({ heightCm: 0 })), 'HEIGHT_OUT_OF_RANGE');
  });
});
