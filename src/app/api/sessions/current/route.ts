import { NextRequest } from 'next/server';
import { fail, handleError, ok } from '@/lib/api';
import { SESSION_COOKIE } from '@/lib/constants';
import { resolveSessionId } from '@/lib/session';
import { ensureSession, toProgressView } from '@/lib/service';

/**
 * GET /api/sessions/current
 * 进度恢复：根据 x-session-id 头或 Cookie 返回已填写数据。
 * 没有会话标识时返回 404 SESSION_NOT_FOUND（由客户端决定是否新建）。
 */
export async function GET(request: NextRequest) {
  try {
    const { sessionId, invalid } = resolveSessionId(request);
    if (invalid) return fail(400, 'INVALID_SESSION_ID', '会话标识格式不合法');
    if (!sessionId) return fail(404, 'SESSION_NOT_FOUND', '当前没有会话，请先创建');

    const user = await ensureSession(sessionId);
    const progress = toProgressView(user);
    const response = ok({ progress });
    // 如果会话来自 header，顺手补发 cookie，保证浏览器刷新后仍可恢复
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
