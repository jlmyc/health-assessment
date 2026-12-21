import { NextRequest } from 'next/server';
import { fail, handleError, ok } from '@/lib/api';
import { resolveSessionId } from '@/lib/session';
import { getResult } from '@/lib/service';

/**
 * GET /api/sessions/current/result
 * 结果页接口：校验订阅状态。
 * - 会员：返回完整结果（含 projectionCurve / targetDate / tdee 等）
 * - 非会员：仅返回脱敏字段 + paywall，受保护字段不出现在响应体中
 */
export async function GET(request: NextRequest) {
  try {
    const { sessionId, invalid } = resolveSessionId(request);
    if (invalid) return fail(400, 'INVALID_SESSION_ID', '会话标识格式不合法');
    if (!sessionId) return fail(404, 'SESSION_NOT_FOUND', '当前没有会话，请先创建');

    const result = await getResult(sessionId);
    return ok(result);
  } catch (error) {
    return handleError(error);
  }
}

export const dynamic = 'force-dynamic';
