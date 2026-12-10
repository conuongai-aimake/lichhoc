import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { calculateEndDateUtc } from "@/lib/timezone";
import { buildMagicLinkUrl, generateMagicToken } from "@/lib/auth";
import { sendMagicLinkEmail } from "@/lib/email";
import { apiErrorResponse, parsePagination } from "@/lib/api-error";

const createEnrollmentSchema = z.object({
  studentEmail: z.string().email(),
  studentFullName: z.string().min(2),
  studentPhoneZalo: z.string().optional().default(""),
  studentTimezone: z.string().default("Asia/Ho_Chi_Minh"),
  templateId: z.string().min(1),
  startDateUtc: z.string().datetime(),
});

export async function GET(req: Request) {
  try {
    const { limit, offset } = parsePagination(new URL(req.url).searchParams);
    const [enrollments, total] = await Promise.all([
      prisma.enrollment.findMany({
        include: {
          student: {
            select: {
              id: true,
              email: true,
              fullName: true,
              phoneZalo: true,
              bookingLocked: true,
              feeBalanceVnd: true,
              timezone: true,
            },
          },
          template: {
            select: {
              id: true,
              name: true,
              tier: true,
              durationPreset: true,
              freeRescheduleLimit: true,
            },
          },
          bookedSessions: { orderBy: { sequenceOrder: "asc" } },
        },
        orderBy: { createdAt: "desc" },
        take: limit,
        skip: offset,
      }),
      prisma.enrollment.count(),
    ]);

    return NextResponse.json({
      enrollments: enrollments.map((e) => ({
        ...e,
        magicLinkUrl: buildMagicLinkUrl(e.magicToken),
      })),
      pagination: { limit, offset, total },
    });
  } catch (error) {
    return apiErrorResponse(
      "ENROLLMENTS_LIST_FAILED",
      "Không thể tải danh sách hồ sơ ghi danh",
      500,
      error
    );
  }
}

/**
 * SRS FR-05: Kích hoạt Hồ sơ Khách hàng
 * - Operator tạo/cập nhật user với Email Google của khách, chọn Template & Start_Date.
 * - Tự động tính End_Date = Start_Date + Thời hạn gói.
 * - Clone danh sách N buổi từ Template sang booked_sessions.
 * - Tự động tìm các sự kiện COHORT_EVENT thuộc quyền lợi gói trong [Start_Date, End_Date].
 * - Sinh Magic Link gửi cho khách hàng.
 */
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = createEnrollmentSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Dữ liệu ghi danh không hợp lệ", issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const { studentEmail, studentFullName, studentPhoneZalo, studentTimezone, templateId, startDateUtc } = parsed.data;
    const template = await prisma.programTemplate.findUnique({
      where: { id: templateId },
      include: { templateSessions: { orderBy: { sequenceOrder: "asc" } } },
    });

    if (!template) {
      return NextResponse.json({ error: "Không tìm thấy Program Template" }, { status: 404 });
    }

    const startDate = new Date(startDateUtc);
    const endDate = calculateEndDateUtc(startDate, template.durationPreset);
    const magicToken = generateMagicToken();

    const student = await prisma.user.upsert({
      where: { email: studentEmail.toLowerCase() },
      update: {
        fullName: studentFullName,
        timezone: studentTimezone,
        ...(studentPhoneZalo ? { phoneZalo: studentPhoneZalo } : {}),
      },
      create: {
        email: studentEmail.toLowerCase(),
        fullName: studentFullName,
        phoneZalo: studentPhoneZalo,
        role: "STUDENT",
        roles: ["STUDENT"],
        timezone: studentTimezone,
      },
    });

    // Find eligible COHORT_EVENTs in [startDate, endDate]
    const autoCohortTiers = Array.isArray(template.autoCohortTiers)
      ? (template.autoCohortTiers as string[])
      : [template.tier];

    const allCohortEvents = await prisma.masterEvent.findMany({
      where: {
        eventType: "COHORT_EVENT",
        startTimeUtc: { gte: startDate, lte: endDate },
      },
      orderBy: { startTimeUtc: "asc" },
    });

    const eligibleCohortEvents = allCohortEvents.filter((evt) => {
      const tiers = Array.isArray(evt.allowedTiers) ? (evt.allowedTiers as string[]) : [];
      return tiers.some((t) => autoCohortTiers.includes(t));
    });

    const enrollment = await prisma.enrollment.create({
      data: {
        studentId: student.id,
        templateId: template.id,
        startDate,
        endDate,
        magicToken,
        bookedSessions: {
          create: template.templateSessions.map((ts) => ({
            sequenceOrder: ts.sequenceOrder,
            title: ts.title,
            sessionMode: ts.sessionMode,
            attendanceStatus: "PENDING",
          })),
        },
      },
      include: {
        student: { select: { id: true, email: true, fullName: true } },
        template: true,
        bookedSessions: { orderBy: { sequenceOrder: "asc" } },
      },
    });

    const magicLinkUrl = buildMagicLinkUrl(magicToken);
    const emailResult = await sendMagicLinkEmail({
      toEmail: student.email,
      studentName: student.fullName,
      programName: template.name,
      startDateUtc: startDate,
      endDateUtc: endDate,
      magicLinkUrl,
    });

    return NextResponse.json(
      {
        enrollment,
        magicLinkUrl,
        emailResult,
        autoEnrolledCohortEvents: eligibleCohortEvents.map((e) => ({
          id: e.id,
          title: e.title,
          startTimeUtc: e.startTimeUtc,
          endTimeUtc: e.endTimeUtc,
        })),
      },
      { status: 201 }
    );
  } catch (error) {
    return NextResponse.json(
      { error: "Không thể kích hoạt hồ sơ khách hàng", detail: String(error) },
      { status: 500 }
    );
  }
}
