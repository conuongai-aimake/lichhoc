import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { buildMagicLinkUrl, generateMagicToken } from "@/lib/auth";
import { apiErrorResponse } from "@/lib/api-error";

/**
 * SRS v1.1 Mục 1 (Student): Cấp lại Magic Link mới nếu khách làm mất link + ghi Audit Log.
 */
export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id: studentId } = await context.params;
    const body = (await req.json().catch(() => ({}))) as { enrollmentId?: string; actorId?: string };

    const enrollment = body.enrollmentId
      ? await prisma.enrollment.findUnique({ where: { id: body.enrollmentId } })
      : await prisma.enrollment.findFirst({
          where: { studentId },
          orderBy: { createdAt: "desc" },
        });

    if (!enrollment) {
      return apiErrorResponse("ENROLLMENT_NOT_FOUND", "Học viên chưa có hồ sơ ghi danh nào", 404);
    }

    const newToken = generateMagicToken();
    const updated = await prisma.enrollment.update({
      where: { id: enrollment.id },
      data: { magicToken: newToken },
    });

    await prisma.auditLog.create({
      data: {
        actorId: body.actorId ?? null,
        action: "MAGIC_LINK_REGENERATED",
        targetType: "Enrollment",
        targetId: updated.id,
        details: { studentId },
      },
    });

    return NextResponse.json({
      enrollmentId: updated.id,
      magicToken: newToken,
      magicLinkUrl: buildMagicLinkUrl(newToken),
    });
  } catch (error) {
    return apiErrorResponse("MAGIC_LINK_REGEN_FAILED", "Không thể cấp lại Magic Link", 500, error);
  }
}
