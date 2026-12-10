import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { buildMagicLinkUrl } from "@/lib/auth";
import { sendMagicLinkEmail } from "@/lib/email";
import { apiErrorResponse } from "@/lib/api-error";

/**
 * POST /api/enrollments/[id]/resend-magic-link
 * Gửi lại email chứa Magic Link tới học viên để lưu trữ & tìm lại dễ dàng.
 */
export async function POST(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const enrollment = await prisma.enrollment.findUnique({
      where: { id },
      include: {
        student: { select: { email: true, fullName: true } },
        template: { select: { name: true } },
      },
    });

    if (!enrollment) {
      return apiErrorResponse("ENROLLMENT_NOT_FOUND", "Không tìm thấy hồ sơ ghi danh", 404);
    }

    const magicLinkUrl = buildMagicLinkUrl(enrollment.magicToken);
    const emailResult = await sendMagicLinkEmail({
      toEmail: enrollment.student.email,
      studentName: enrollment.student.fullName,
      programName: enrollment.template.name,
      startDateUtc: enrollment.startDate,
      endDateUtc: enrollment.endDate,
      magicLinkUrl,
    });

    await prisma.auditLog.create({
      data: {
        action: "MAGIC_LINK_EMAIL_SENT",
        targetType: "Enrollment",
        targetId: enrollment.id,
        details: { toEmail: enrollment.student.email, sent: emailResult.sent, provider: emailResult.provider },
      },
    });

    return NextResponse.json({
      magicLinkUrl,
      emailResult,
    });
  } catch (error) {
    return apiErrorResponse("RESEND_MAGIC_LINK_FAILED", "Không thể gửi lại email Magic Link", 500, error);
  }
}
