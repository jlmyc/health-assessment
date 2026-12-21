'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ApiError, apiGet, apiSend } from '@/lib/client';
import {
  ACTIVITY_LABELS,
  BMI_LABELS,
  formatDate,
  type ProgressView,
  type ResultPayload,
} from '@/lib/ui-types';
import { ProjectionChart } from '@/components/ProjectionChart';

type StepKey = 1 | 2 | 3;

const ACTIVITY_OPTIONS = Object.entries(ACTIVITY_LABELS);

export function FunnelClient() {
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [progress, setProgress] = useState<ProgressView | null>(null);
  const [booting, setBooting] = useState(true);
  const [step, setStep] = useState<StepKey>(1);
  const [result, setResult] = useState<ResultPayload | null>(null);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [gender, setGender] = useState<ProgressView['answers']['gender']>(null);
  const [goal, setGoal] = useState<ProgressView['answers']['goal']>(null);
  const [age, setAge] = useState('');
  const [heightCm, setHeightCm] = useState('');
  const [weightKg, setWeightKg] = useState('');
  const [targetWeightKg, setTargetWeightKg] = useState('');
  const [activityLevel, setActivityLevel] = useState<ProgressView['answers']['activityLevel']>(null);

  const applyProgress = useCallback((p: ProgressView) => {
    setProgress(p);
    setSessionId(p.sessionId);
    setGender(p.answers.gender);
    setGoal(p.answers.goal);
    setAge(p.answers.age !== null ? String(p.answers.age) : '');
    setHeightCm(p.answers.heightCm !== null ? String(p.answers.heightCm) : '');
    setWeightKg(p.answers.weightKg !== null ? String(p.answers.weightKg) : '');
    setTargetWeightKg(p.answers.targetWeightKg !== null ? String(p.answers.targetWeightKg) : '');
    setActivityLevel(p.answers.activityLevel);
  }, []);

  // 启动：尝试恢复进度；没有会话则新建
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const restored = await apiGet<{ progress: ProgressView }>('/api/sessions/current');
        if (cancelled) return;
        applyProgress(restored.progress);
        const p = restored.progress;
        if (p.status === 'completed') {
          const res = await apiGet<ResultPayload>('/api/sessions/current/result');
          if (!cancelled) setResult(res);
        } else if (p.answers.gender === null) {
          setStep(1);
        } else if (p.answers.goal === null) {
          setStep(2);
        } else {
          setStep(3);
        }
      } catch (e) {
        if (cancelled) return;
        if (e instanceof ApiError && e.code === 'SESSION_NOT_FOUND') {
          try {
            const created = await apiSend<{ progress: ProgressView }>('/api/sessions', 'POST');
            if (!cancelled) applyProgress(created.progress);
          } catch (e2) {
            if (!cancelled) setError(e2 instanceof Error ? e2.message : '初始化失败');
          }
        } else {
          setError(e instanceof Error ? e.message : '加载失败');
        }
      } finally {
        if (!cancelled) setBooting(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [applyProgress]);

  const save = useCallback(
    async (patch: Record<string, unknown>) => {
      setSaving(true);
      setError(null);
      try {
        const res = await apiSend<{ progress: ProgressView; changed: boolean }>(
          '/api/sessions/current/progress',
          'PATCH',
          patch,
        );
        applyProgress(res.progress);
        return res.progress;
      } catch (e) {
        setError(e instanceof Error ? e.message : '保存失败');
        throw e;
      } finally {
        setSaving(false);
      }
    },
    [applyProgress],
  );

  const chooseGender = async (value: 'male' | 'female') => {
    setGender(value);
    try {
      await save({ gender: value, step: 1 });
      setStep(2);
    } catch {
      /* 错误已展示 */
    }
  };

  const chooseGoal = async (value: 'lose_weight' | 'maintain_weight' | 'gain_weight') => {
    setGoal(value);
    try {
      await save({ goal: value, step: 2 });
      setStep(3);
    } catch {
      /* 错误已展示 */
    }
  };

  const submitBody = async () => {
    const nums = {
      age: Number(age),
      heightCm: Number(heightCm),
      weightKg: Number(weightKg),
      targetWeightKg: Number(targetWeightKg),
    };
    if (!activityLevel) {
      setError('请选择运动频率');
      return;
    }
    if (Object.values(nums).some((n) => !Number.isFinite(n) || n <= 0)) {
      setError('请填写有效的身体数据');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await save({ ...nums, activityLevel, step: 3 });
      await apiSend('/api/sessions/current/submit', 'POST');
      const res = await apiGet<ResultPayload>('/api/sessions/current/result');
      setResult(res);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) {
      setError(e instanceof Error ? e.message : '提交失败，请检查数据');
    } finally {
      setBusy(false);
    }
  };

  const payNow = async () => {
    setBusy(true);
    setError(null);
    try {
      await apiSend('/api/pay', 'POST', { sessionId, plan: 'monthly' });
      const res = await apiGet<ResultPayload>('/api/sessions/current/result');
      setResult(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : '支付失败');
    } finally {
      setBusy(false);
    }
  };

  const stepIndex = result ? 4 : step;
  const progressPct = result ? 100 : stepIndex === 1 ? 25 : stepIndex === 2 ? 50 : 75;

  const bmiCategory = result ? BMI_LABELS[result.result.bmiCategory] ?? result.result.bmiCategory : '';

  const title = useMemo(() => {
    if (result) return '';
    if (step === 1) return '先认识一下你';
    if (step === 2) return '你的目标是什么？';
    return '最后，告诉我们你的身体数据';
  }, [step, result]);

  if (booting) {
    return (
      <div className="loading">
        <div className="spinner" />
        <div>正在恢复你的进度…</div>
      </div>
    );
  }

  if (result) {
    const full = !result.locked;
    return (
      <>
        <div className="card">
          <div className="result-hero">
            <div className="eyebrow">你的健康评估报告</div>
            <div className="big">
              {result.result.bmi}
              <small> BMI</small>
            </div>
            <div className="sub" style={{ marginBottom: 0 }}>
              身体质量指数：{bmiCategory}
            </div>
          </div>

          <div className="metrics">
            <div className="metric">
              <div className="k">基础代谢 BMR</div>
              <div className="v">
                {result.result.bmr}
                <span className="u">kcal/天</span>
              </div>
            </div>
            <div className="metric">
              <div className="k">建议摄入</div>
              <div className="v">
                {result.result.dailyCalories}
                <span className="u">kcal/天</span>
              </div>
            </div>
          </div>

          {full && (
            <>
              <div className="curve">
                <div className="curve-head">
                  <span className="t">体重预测曲线</span>
                  <span className="d">共 {result.result.durationWeeks} 周</span>
                </div>
                <ProjectionChart points={result.result.projectionCurve} />
              </div>

              <ul className="list">
                <li>
                  <span className="k">每日总消耗 TDEE</span>
                  <span className="v">{result.result.tdee} kcal</span>
                </li>
                <li>
                  <span className="k">每周变化</span>
                  <span className="v">{result.result.weeklyRateKg} kg/周</span>
                </li>
                <li>
                  <span className="k">预计达成目标</span>
                  <span className="v">{formatDate(result.result.targetDate)}</span>
                </li>
                <li>
                  <span className="k">会员状态</span>
                  <span className="v">
                    已解锁 <span className="badge">会员</span>
                  </span>
                </li>
              </ul>
              <p className="saving" style={{ marginTop: 14 }}>
                计算口径：{result.result.formula}
              </p>
            </>
          )}

          {!full && (
            <>
              <div className="locked">
                <div className="lock-title">🔒 完整报告已锁定</div>
                <div className="lock-desc">
                  解锁后可查看每周体重预测曲线、每日总消耗、预计达成目标日期等完整数据。
                </div>
              </div>

              <div className="paywall">
                <h3>解锁你的专属减脂计划</h3>
                <p>{result.paywall.message}</p>
                <div className="price">
                  ¥{(result.paywall.priceCents / 100).toFixed(0)}
                  <small> / 月（模拟支付，不会真实扣款）</small>
                </div>
                <button className="btn" onClick={payNow} disabled={busy}>
                  {busy ? '处理中…' : '立即解锁完整报告'}
                </button>
              </div>
            </>
          )}

          {error && <p className="error">{error}</p>}
        </div>
      </>
    );
  }

  return (
    <>
      <div className="progress">
        <div className="progress-bar" style={{ width: `${progressPct}%` }} />
      </div>

      <div className="card">
        <div className="eyebrow">第 {stepIndex} / 3 步</div>
        <h1>{title}</h1>
        {step === 1 && <p className="sub">选择你的性别，帮助我们用更准确的公式计算基础代谢。</p>}
        {step === 2 && <p className="sub">无论减重、增重还是维持，我们都会给出适合你的节奏。</p>}
        {step === 3 && <p className="sub">数据仅用于本次评估，不会与第三方共享。</p>}

        {step === 1 && (
          <>
            <button
              className={`option ${gender === 'female' ? 'selected' : ''}`}
              onClick={() => chooseGender('female')}
              disabled={saving}
            >
              <span className="icon">👩</span>
              <span>
                <div className="title">女性</div>
                <div className="desc">使用女性 Mifflin-St Jeor 公式</div>
              </span>
            </button>
            <button
              className={`option ${gender === 'male' ? 'selected' : ''}`}
              onClick={() => chooseGender('male')}
              disabled={saving}
            >
              <span className="icon">👨</span>
              <span>
                <div className="title">男性</div>
                <div className="desc">使用男性 Mifflin-St Jeor 公式</div>
              </span>
            </button>
          </>
        )}

        {step === 2 && (
          <>
            <button
              className={`option ${goal === 'lose_weight' ? 'selected' : ''}`}
              onClick={() => chooseGoal('lose_weight')}
              disabled={saving}
            >
              <span className="icon">📉</span>
              <span>
                <div className="title">减重</div>
                <div className="desc">每周约 0.5 kg，稳步达成目标</div>
              </span>
            </button>
            <button
              className={`option ${goal === 'maintain_weight' ? 'selected' : ''}`}
              onClick={() => chooseGoal('maintain_weight')}
              disabled={saving}
            >
              <span className="icon">⚖️</span>
              <span>
                <div className="title">维持体重</div>
                <div className="desc">保持当前体重与健康状态</div>
              </span>
            </button>
            <button
              className={`option ${goal === 'gain_weight' ? 'selected' : ''}`}
              onClick={() => chooseGoal('gain_weight')}
              disabled={saving}
            >
              <span className="icon">📈</span>
              <span>
                <div className="title">增重</div>
                <div className="desc">每周约 0.25 kg，健康增重</div>
              </span>
            </button>
          </>
        )}

        {step === 3 && (
          <>
            <div className="field">
              <label>
                年龄 <span className="hint">14–100 岁</span>
              </label>
              <input
                type="number"
                inputMode="numeric"
                value={age}
                onChange={(e) => setAge(e.target.value)}
                placeholder="例如 28"
              />
            </div>
            <div className="row">
              <div className="field">
                <label>
                  身高 <span className="hint">cm</span>
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  value={heightCm}
                  onChange={(e) => setHeightCm(e.target.value)}
                  placeholder="例如 165"
                />
              </div>
              <div className="field">
                <label>
                  当前体重 <span className="hint">kg</span>
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  value={weightKg}
                  onChange={(e) => setWeightKg(e.target.value)}
                  placeholder="例如 65"
                />
              </div>
            </div>
            <div className="field">
              <label>
                目标体重 <span className="hint">kg</span>
              </label>
              <input
                type="number"
                inputMode="decimal"
                value={targetWeightKg}
                onChange={(e) => setTargetWeightKg(e.target.value)}
                placeholder="例如 58"
              />
            </div>
            <div className="field">
              <label>运动频率</label>
              <select
                value={activityLevel ?? ''}
                onChange={(e) =>
                  setActivityLevel((e.target.value || null) as ProgressView['answers']['activityLevel'])
                }
              >
                <option value="">请选择</option>
                {ACTIVITY_OPTIONS.map(([key, v]) => (
                  <option key={key} value={key}>
                    {v.title} — {v.desc}
                  </option>
                ))}
              </select>
            </div>

            <button className="btn" onClick={submitBody} disabled={busy || saving}>
              {busy ? '正在计算…' : '生成我的健康报告'}
            </button>
            <button className="btn btn-ghost" onClick={() => setStep(2)} disabled={busy}>
              返回上一步
            </button>
          </>
        )}

        {error && <p className="error">{error}</p>}
        {saving && <div className="saving">正在保存进度…</div>}
      </div>

      <div className="trust">
        <span>🔒 数据加密存储</span>
        <span>⏱️ 约 1 分钟完成</span>
        <span>🔄 进度自动保存</span>
      </div>
    </>
  );
}
