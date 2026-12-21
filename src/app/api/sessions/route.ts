import { NextRequest, NextResponse } from 'next/server';
import { handleError, ok } from '@/lib/api';
import { newSessionId } from '@/lib/session';
import { SESSION_COOKIE } from '@/lib/constants';
import { ensureSession, toProgressView } from '@/lib/service';

/**
 * POST /api/sessions
 * 创建一个匿名会话（随机 UUID），并写入 HttpOnly Cookie。
 * 响应：{ data: { progress, sessionId } }
 */
export async function POST(request: NextRequest) {
  try {
    const sessionId = newSessionId();
    const user = await ensureSession(sessionId);
    const progress = toProgressView(user);
    const response = ok({ sessionId, progress }, 201);
    response.cookies.set(SESSION_COOKIE, sessionId, {
      httpOnly: true,
      sameSite: 'lax',
      secure: request.nextUrl.protocol === 'https:',
      path: '/',
      maxAge: 60 * 60 * 24 * 30,
    });
    return response;
  } catch (error) {
    return handleError(error);
  }
}

export const dynamic = 'force-dynamic';
