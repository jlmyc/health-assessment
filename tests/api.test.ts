import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { randomUUID } from 'node:crypto';
import { POST as createSession } from '@/app/api/sessions/route';
import { GET as getCurrent } from '@/app/api/sessions/current/route';
import { PATCH as patchProgress } from '@/app/api/sessions/current/progress/route';
import { POST as submit } from '@/app/api/sessions/current/submit/route';
import { GET as getResultRoute } from '@/app/api/sessions/current/result/route';
import { POST as payRoute } from '@/app/api/pay/route';

const BASE = 'http://localhost:3000';

function req(
  path: string,
  options: { method?: string; body?: unknown; sessionId?: string; rawBody?: string } = {},
): NextRequest {
  const headers: Record<string, string> = {};
  if (options.sessionId) headers['x-session-id'] = options.sessionId;
  if (options.body !== undefined || options.rawBody !== undefined) {
    headers['content-type'] = 'application/json';
  }
  const init = {
    method: options.method ?? 'GET',
    headers,
    ...(options.rawBody !== undefined
      ? { body: options.rawBody }
      : options.body !== undefined
        ? { body: JSON.stringify(options.body) }
        : {}),
  };
  return new NextRequest(BASE + path, init);
}

const validAnswers = {
  gender: 'male',
  goal: 'lose_weight',
  age: 35,
  heightCm: 178,
  weightKg: 88,
  targetWeightKg: 78,
  activityLevel: 'light',
};

async function json(res: Response) {
  return { status: res.status, body: await res.json() };
}

describe('HTTP API', () => {
  it('POST /api/sessions 创建会话并设置 HttpOnly Cookie', async () => {
    const res = await createSession(req('/api/sessions', { method: 'POST' }));
    const { status, body } = await json(res);
    expect(status).toBe(201);
    expect(body.data.sessionId).toMatch(/^[0-9a-f-]{36}$/);
    expect(res.headers.get('set-cookie')).toContain('ha_sid=');
    expect(res.headers.get('set-cookie')).toContain('HttpOnly');
    expect(body.data.progress.currentStep).toBe(1);
  });

  it('GET /api/sessions/current 无会话 -> 404', async () => {
    const { status, body } = await json(await getCurrent(req('/api/sessions/current')));
    expect(status).toBe(404);
    expect(body.error.code).toBe('SESSION_NOT_FOUND');
  });

  it('GET /api/sessions/current 非法 sessionId -> 400', async () => {
    const { status, body } = await json(
      await getCurrent(req('/api/sessions/current', { sessionId: 'not-a-uuid' })),
    );
    expect(status).toBe(400);
    expect(body.error.code).toBe('INVALID_SESSION_ID');
  });

  it('Cookie 方式恢复进度（模拟刷新页面）', async () => {
    const created = await createSession(req('/api/sessions', { method: 'POST' }));
    const cookie = created.headers.get('set-cookie')!.split(';')[0];
    const sid = cookie.split('=')[1];

    await patchProgress(
      req('/api/sessions/current/progress', {
        method: 'PATCH',
        body: { gender: 'male' },
        sessionId: sid,
      }),
    );

    const restored = await getCurrent(
      new NextRequest(BASE + '/api/sessions/current', { headers: { cookie } }),
    );
    const { status, body } = await json(restored);
    expect(status).toBe(200);
    expect(body.data.progress.answers.gender).toBe('male');
    expect(body.data.progress.completedSteps).toEqual([1]);
  });

  it('PATCH 增量保存 -> 乱序 -> 提交 -> 脱敏结果', async () => {
    const sid = randomUUID();
    // 先保存第 3 步，再保存第 1、2 步
    let r = await patchProgress(
      req('/api/sessions/current/progress', {
        method: 'PATCH',
        sessionId: sid,
        body: {
          age: validAnswers.age,
          heightCm: validAnswers.heightCm,
          weightKg: validAnswers.weightKg,
          targetWeightKg: validAnswers.targetWeightKg,
          activityLevel: validAnswers.activityLevel,
        },
      }),
    );
    expect(r.status).toBe(200);
    let body = (await r.json()).data;
    expect(body.progress.currentStep).toBe(1);

    await patchProgress(
      req('/api/sessions/current/progress', {
        method: 'PATCH',
        sessionId: sid,
        body: { gender: validAnswers.gender },
      }),
    );
    r = await patchProgress(
      req('/api/sessions/current/progress', {
        method: 'PATCH',
        sessionId: sid,
        body: { goal: validAnswers.goal },
      }),
    );
    body = (await r.json()).data;
    expect(body.progress.canSubmit).toBe(true);
    expect(body.progress.completedSteps).toEqual([1, 2, 3]);

    const submitRes = await json(
      await submit(req('/api/sessions/current/submit', { method: 'POST', sessionId: sid })),
    );
    expect(submitRes.status).toBe(200);
    expect(submitRes.body.data.result.bmi).toBeGreaterThan(0);

    const resultRes = await json(
      await getResultRoute(req('/api/sessions/current/result', { sessionId: sid })),
    );
    expect(resultRes.status).toBe(200);
    expect(resultRes.body.data.locked).toBe(true);
    const serialized = JSON.stringify(resultRes.body);
    expect(serialized).not.toContain('projectionCurve');
    expect(serialized).not.toContain('targetDate');
  });

  it('重复提交相同内容幂等：changed=false', async () => {
    const sid = randomUUID();
    const first = await json(
      await patchProgress(
        req('/api/sessions/current/progress', {
          method: 'PATCH',
          sessionId: sid,
          body: { gender: 'female' },
        }),
      ),
    );
    const second = await json(
      await patchProgress(
        req('/api/sessions/current/progress', {
          method: 'PATCH',
          sessionId: sid,
          body: { gender: 'female' },
        }),
      ),
    );
    expect(first.body.data.changed).toBe(true);
    expect(second.body.data.changed).toBe(false);
    expect(second.body.data.progress.version).toBe(first.body.data.progress.version);
  });

  it('非法输入拦截：越界数值 / NaN / 字符串注入 / 未知字段', async () => {
    const sid = randomUUID();
    const cases: Array<{ body?: unknown; rawBody?: string; expectStatus: number }> = [
      { body: { heightCm: 251 }, expectStatus: 422 },
      { body: { heightCm: 0 }, expectStatus: 422 },
      { body: { weightKg: 500 }, expectStatus: 422 },
      { body: { age: 12 }, expectStatus: 422 },
      { body: { age: 30.5 }, expectStatus: 422 },
      { body: { targetWeightKg: 400 }, expectStatus: 422 },
      { body: { heightCm: '170; DROP TABLE "User";--' }, expectStatus: 422 },
      { body: { weightKg: null }, expectStatus: 422 },
      { body: { gender: 'robot' }, expectStatus: 422 },
      { body: { goal: 'become_rich' }, expectStatus: 422 },
      { body: { activityLevel: 'extreme' }, expectStatus: 422 },
      { body: { age: 30, isAdmin: true }, expectStatus: 422 },
      { body: {}, expectStatus: 422 },
      { rawBody: '{bad json', expectStatus: 400 },
      { rawBody: '{"heightCm": 1e400}', expectStatus: 422 },
    ];
    for (const c of cases) {
      const res = await json(
        await patchProgress(
          req('/api/sessions/current/progress', {
            method: 'PATCH',
            sessionId: sid,
            body: c.body,
            rawBody: c.rawBody,
          }),
        ),
      );
      expect(res.status, JSON.stringify(c)).toBe(c.expectStatus);
      expect(res.body.error).toBeTruthy();
    }

    // 非法输入之后数据库仍然干净：没有任何字段被写入
    const progress = await json(
      await getCurrent(req('/api/sessions/current', { sessionId: sid })),
    );
    const a = progress.body.data.progress.answers;
    expect(Object.values(a).every((v) => v === null)).toBe(true);
  });

  it('/pay 后结果从脱敏变为完整（端到端）', async () => {
    const sid = randomUUID();
    await patchProgress(
      req('/api/sessions/current/progress', {
        method: 'PATCH',
        sessionId: sid,
        body: validAnswers,
      }),
    );
    await submit(req('/api/sessions/current/submit', { method: 'POST', sessionId: sid }));

    const before = await json(
      await getResultRoute(req('/api/sessions/current/result', { sessionId: sid })),
    );
    expect(before.body.data.locked).toBe(true);

    const paid = await json(
      await payRoute(
        req('/api/pay', {
          method: 'POST',
          body: { sessionId: sid, plan: 'annual', paymentRef: 'test-ref' },
        }),
      ),
    );
    expect(paid.status).toBe(200);
    expect(paid.body.data.subscriptionStatus).toBe('active');
    expect(paid.body.data.alreadyPaid).toBe(false);

    const after = await json(
      await getResultRoute(req('/api/sessions/current/result', { sessionId: sid })),
    );
    expect(after.body.data.locked).toBe(false);
    expect(after.body.data.result.projectionCurve.length).toBeGreaterThan(0);
    expect(after.body.data.result.targetDate).toBeTruthy();
    expect(after.body.data.result.tdee).toBeGreaterThan(0);
  });

  it('/pay 缺少 sessionId -> 400；非法 sessionId -> 400', async () => {
    const noId = await json(await payRoute(req('/api/pay', { method: 'POST', body: {} })));
    expect(noId.status).toBe(400);
    expect(noId.body.error.code).toBe('SESSION_ID_REQUIRED');

    const bad = await json(
      await payRoute(req('/api/pay', { method: 'POST', body: { sessionId: 'abc' } })),
    );
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('INVALID_SESSION_ID');
  });

  it('/pay 接受空 body + x-session-id 头', async () => {
    const sid = randomUUID();
    const res = await json(
      await payRoute(req('/api/pay', { method: 'POST', sessionId: sid })),
    );
    expect(res.status).toBe(200);
    expect(res.body.data.subscriptionStatus).toBe('active');
  });

  it('/pay 非法 plan -> 422', async () => {
    const sid = randomUUID();
    const res = await json(
      await payRoute(
        req('/api/pay', { method: 'POST', body: { sessionId: sid, plan: 'free_lifetime' } }),
      ),
    );
    expect(res.status).toBe(422);
  });

  it('未填完提交 -> 409；未完成取结果 -> 409', async () => {
    const sid = randomUUID();
    await patchProgress(
      req('/api/sessions/current/progress', {
        method: 'PATCH',
        sessionId: sid,
        body: { gender: 'female' },
      }),
    );
    const s = await json(
      await submit(req('/api/sessions/current/submit', { method: 'POST', sessionId: sid })),
    );
    expect(s.status).toBe(409);
    expect(s.body.error.code).toBe('ASSESSMENT_INCOMPLETE');

    const g = await json(
      await getResultRoute(req('/api/sessions/current/result', { sessionId: sid })),
    );
    expect(g.status).toBe(409);
  });

  it('提交时目标不合理 -> 422', async () => {
    const sid = randomUUID();
    await patchProgress(
      req('/api/sessions/current/progress', {
        method: 'PATCH',
        sessionId: sid,
        body: { ...validAnswers, targetWeightKg: 95 },
      }),
    );
    const s = await json(
      await submit(req('/api/sessions/current/submit', { method: 'POST', sessionId: sid })),
    );
    expect(s.status).toBe(422);
    expect(s.body.error.code).toBe('TARGET_WEIGHT_UNREASONABLE');
  });
});
