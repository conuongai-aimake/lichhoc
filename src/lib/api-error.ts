import { NextResponse } from "next/server";

const DEFAULT_PAGE_LIMIT = 50;
const MAX_PAGE_LIMIT = 200;

/**
 * Chuẩn hóa tham số phân trang cho mọi API danh sách (AGENTS.md Mục 7: cấm API danh sách thiếu phân trang).
 */
export function parsePagination(searchParams: URLSearchParams): {
  limit: number;
  offset: number;
} {
  const rawLimit = Number(searchParams.get("limit") ?? DEFAULT_PAGE_LIMIT);
  const rawOffset = Number(searchParams.get("offset") ?? 0);

  const limit = Number.isFinite(rawLimit)
    ? Math.max(1, Math.min(Math.floor(rawLimit), MAX_PAGE_LIMIT))
    : DEFAULT_PAGE_LIMIT;
  const offset = Number.isFinite(rawOffset) ? Math.max(0, Math.floor(rawOffset)) : 0;

  return { limit, offset };
}

/**
 * Trả lỗi chuẩn hóa có mã lỗi & ngữ cảnh; log lỗi gốc ở server nhưng không rò rỉ secret/stack ra client.
 */
export function apiErrorResponse(
  code: string,
  userMessage: string,
  status: number,
  cause?: unknown
) {
  if (cause) {
    const safeMessage = cause instanceof Error ? cause.message : String(cause);
    console.error(`[API_ERROR:${code}] ${userMessage} | cause=${safeMessage}`);
  }
  return NextResponse.json({ code, error: userMessage }, { status });
}
