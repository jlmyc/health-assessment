import { randomUUID } from 'node:crypto';
import type { NextRequest } from 'next/server';
import { SESSION_COOKIE, SESSION_HEADER } from '@/lib/constants';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidSessionId(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value);
}

export function newSessionId(): string {
  return randomUUID();
}

/**
 * 解析会话标识：优先 x-session-id 头，其次 cookie。
 * 返回值可能为空；格式不合法的标识视为无效（不当作新会话）。
 */
export function resolveSessionId(request: NextRequest): {
  sessionId: string | null;
  invalid: boolean;
  source: 'header' | 'cookie' | 'none';
} {
  const header = request.headers.get(SESSION_HEADER);
  if (header !== null && header !== '') {
    if (!isValidSessionId(header)) return { sessionId: null, invalid: true, source: 'header' };
    return { sessionId: header, invalid: false, source: 'header' };
  }
  const cookie = request.cookies.get(SESSION_COOKIE)?.value;
  if (cookie !== undefined && cookie !== '') {
    if (!isValidSessionId(cookie)) return { sessionId: null, invalid: true, source: 'cookie' };
    return { sessionId: cookie, invalid: false, source: 'cookie' };
  }
  return { sessionId: null, invalid: false, source: 'none' };
}
