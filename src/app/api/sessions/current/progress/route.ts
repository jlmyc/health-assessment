import { NextRequest } from 'next/server';
import { fail, handleError, ok, readJson } from '@/lib/api';
import { stepPayloadSchema } from '@/lib/schemas';
import { resolveSessionId } from '@/lib/session';
import { saveStep, type StepPatch } from '@/lib/service';
import { SESSION_COOKIE } from '@/lib/constants';

/**
 * PATCH /api/sessions/current/progress
 * 分步增量保存。请求头 x-session-id 或 Cookie 指定会话。
 * Body: { gender?, goal?, age?, heightCm?, weightKg?, targetWeightKg?, activityLevel?, step? }
 * 乱序、重复提交均安全；重复提交同一内容为幂等（changed=false）。
 */
export async function PATCH(request: NextRequest) {
  try {
    const { sessionId, invalid } = resolveSessionId(request);
    if (invalid) return fail(400, 'INVALID_SESSION_ID', '会话标识格式不合法');
    if (!sessionId) return fail(404, 'SESSION_NOT_FOUND', '当前没有会话，请先创建');

    const body = await readJson(request);
    const payload = stepPayloadSchema.parse(body);
    const { step: _step, ...patch } = payload;

    const { progress, changed } = await saveStep(sessionId, patch as StepPatch);
    const response = ok({ progress, changed });
    if (request.headers.get('x-session-id') && !request.cookies.get(SESSION_COOKIE)) {
      response.cookies.set(SESSION_COOKIE, sessionId, {
        httpOnly: true,
        sameSite: 'lax',
        secure: request.nextUrl.protocol === 'https:',
        path: '/',
        maxAge: 60 * 60 * 24 * 30,
      });
    }
    return response;
  } catch (error) {
    return handleError(error);
  }
}

export const dynamic = 'force-dynamic';
