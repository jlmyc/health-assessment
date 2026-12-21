import { NextResponse } from 'next/server';
import { ZodError } from 'zod';
import { HealthInputError } from '@/lib/health';

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export function ok<T>(data: T, status = 200): NextResponse {
  return NextResponse.json({ data }, { status });
}

export function fail(
  status: number,
  code: string,
  message: string,
  details?: unknown,
): NextResponse {
  const body: ApiErrorBody = { error: { code, message, ...(details ? { details } : {}) } };
  return NextResponse.json(body, { status });
}

export function notFound(message = '资源不存在'): NextResponse {
  return fail(404, 'NOT_FOUND', message);
}

export function badRequest(message: string, details?: unknown): NextResponse {
  return fail(400, 'BAD_REQUEST', message, details);
}

export function validationError(error: ZodError): NextResponse {
  return fail(422, 'VALIDATION_ERROR', '请求参数校验失败', error.issues);
}

/** 把业务异常统一映射为 HTTP 响应 */
export function handleError(error: unknown): NextResponse {
  if (error instanceof ZodError) return validationError(error);
  if (error instanceof HealthInputError) {
    return fail(422, error.code, error.message);
  }
  if (isDomainError(error)) {
    return fail(error.status, error.code, error.message);
  }
  if (error instanceof SyntaxError) {
    return fail(400, 'INVALID_JSON', '请求体不是合法 JSON');
  }
  console.error('[api] unexpected error', error);
  return fail(500, 'INTERNAL_ERROR', '服务器内部错误');
}

function isDomainError(error: unknown): error is { status: number; code: string; message: string } {
  return (
    typeof error === 'object' &&
    error !== null &&
    'status' in error &&
    'code' in error &&
    typeof (error as { status?: unknown }).status === 'number'
  );
}

export function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: string }).code === 'P2002'
  );
}

/** 读取 JSON body，解析失败抛出 ZodError 风格错误 */
export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new SyntaxError('请求体不是合法 JSON');
  }
}
