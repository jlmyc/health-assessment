import { NextRequest } from 'next/server';
import { fail, handleError, ok, readJson } from '@/lib/api';
import { paymentSchema } from '@/lib/schemas';
import { isValidSessionId, resolveSessionId } from '@/lib/session';
import { pay } from '@/lib/service';

/**
 * POST /api/pay
 * 模拟支付回调。Body: { sessionId?, plan?, paymentRef? }
 * sessionId 可来自 body，也可来自 x-session-id 头或 Cookie。
 * 幂等：重复调用不会重复计费/改变 paidAt。
 */
export async function POST(request: NextRequest) {
  try {
    let body: unknown = {};
    const raw = await request.text();
    if (raw.trim() !== '') {
      try {
        body = JSON.parse(raw);
      } catch {
        return fail(400, 'INVALID_JSON', '请求体不是合法 JSON');
      }
    }
    const payload = paymentSchema.parse(body);

    const fromRequest = resolveSessionId(request);
    const sessionId = payload.sessionId ?? fromRequest.sessionId;
    if (sessionId && !isValidSessionId(sessionId)) {
      return fail(400, 'INVALID_SESSION_ID', '会话标识格式不合法');
    }
    if (!sessionId) return fail(400, 'SESSION_ID_REQUIRED', '缺少 sessionId');

    const result = await pay(sessionId, { plan: payload.plan, paymentRef: payload.paymentRef });
    return ok(result);
  } catch (error) {
    return handleError(error);
  }
}

export const dynamic = 'force-dynamic';
