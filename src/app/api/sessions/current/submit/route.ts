import { NextRequest } from 'next/server';
import { fail, handleError, ok } from '@/lib/api';
import { resolveSessionId } from '@/lib/session';
import { submitAssessment } from '@/lib/service';

/**
 * POST /api/sessions/current/submit
 * 校验数据完整后执行服务端健康评估并持久化结果。
 * 幂等：答案未变化时重复提交返回已存结果（cached=true）。
 */
export async function POST(request: NextRequest) {
  try {
    const { sessionId, invalid } = resolveSessionId(request);
    if (invalid) return fail(400, 'INVALID_SESSION_ID', '会话标识格式不合法');
    if (!sessionId) return fail(404, 'SESSION_NOT_FOUND', '当前没有会话，请先创建');

    const { result, cached } = await submitAssessment(sessionId);
    return ok({ sessionId, result, cached });
  } catch (error) {
    return handleError(error);
  }
}

export const dynamic = 'force-dynamic';
