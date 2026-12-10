import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { apiErrorResponse, parsePagination } from "@/lib/api-error";

export async function GET(req: Request) {
  try {
    const { limit, offset } = parsePagination(new URL(req.url).searchParams);
    const [logs, total] = await Promise.all([
      prisma.auditLog.findMany({
        include: { actor: { select: { fullName: true, email: true, role: true } } },
        orderBy: { createdAt: "desc" },
        take: limit,
        skip: offset,
      }),
      prisma.auditLog.count(),
    ]);
    return NextResponse.json({ logs, pagination: { limit, offset, total } });
  } catch (error) {
    return apiErrorResponse("AUDIT_LOGS_FAILED", "Không thể tải nhật ký thao tác hệ thống", 500, error);
  }
}
