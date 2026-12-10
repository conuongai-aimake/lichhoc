import { NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { evaluateDominoReschedule } from "@/engine";

const rescheduleSchema = z.object({
  enrollmentId: z.string().min(1),
  actorId: z.string().min(1),
  targetSessionId: z.string().min(1),
  proposedStartUtc: z.string().datetime(),
  proposedEndUtc: z.string().datetime(),
  proposedZoomId: z.string().nullable().optional(),
  subsequentProposedSlots: z
    .array(
      z.object({
        sequenceOrder: z.number().int().min(1),
        startUtc: z.string().datetime(),
        endUtc: z.string().datetime(),
        zoomId: z.string().nullable().optional(),
      })
    )
    .optional(),
  isOperatorOverride: z.boolean().optional().default(false),
});

/**
 * SRS FR-08, FR-09, FR-10: Xử lý dời lịch (chặn <24h, Domino Cách 1, hạn mức 2 lượt miễn phí & thu phí, ghi reschedule_logs).
 */
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = rescheduleSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Dữ liệu dời lịch không hợp lệ", issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const input = parsed.data;
    const [enrollment, feeSetting] = await Promise.all([
      prisma.enrollment.findUnique({
        where: { id: input.enrollmentId },
        include: {
          template: true,
          bookedSessions: {
            where: { attendanceStatus: { not: "RESCHEDULED" } },
            include: { assignments: true },
            orderBy: { sequenceOrder: "asc" },
          },
        },
      }),
      prisma.systemSetting.findUnique({ where: { key: "RESCHEDULE_FEE_VND" } }),
    ]);

    if (!enrollment) {
      return NextResponse.json({ error: "Không tìm thấy hồ sơ ghi danh" }, { status: 404 });
    }

    const activeSessions = enrollment.bookedSessions.filter(
      (s) => s.startTimeUtc && s.endTimeUtc
    );

    const evaluation = evaluateDominoReschedule({
      nowUtc: new Date(),
      allSessions: activeSessions.map((s) => ({
        id: s.id,
        sequenceOrder: s.sequenceOrder,
        startUtc: s.startTimeUtc!,
        endUtc: s.endTimeUtc!,
      })),
      targetSessionId: input.targetSessionId,
      proposedStartUtc: new Date(input.proposedStartUtc),
      proposedEndUtc: new Date(input.proposedEndUtc),
      subsequentProposedSlots: input.subsequentProposedSlots?.map((p) => ({
        sequenceOrder: p.sequenceOrder,
        startUtc: new Date(p.startUtc),
        endUtc: new Date(p.endUtc),
      })),
      startDateUtc: enrollment.startDate,
      endDateUtc: enrollment.endDate,
      maxSessionsPerWeek: enrollment.template.maxSessionsPerWeek,
      minHoursBetweenSessions: enrollment.template.minHoursBetweenSessions,
      rescheduleUsedCount: enrollment.rescheduleUsedCount,
      freeRescheduleLimit: enrollment.template.freeRescheduleLimit,
      paidRescheduleApproved: enrollment.paidRescheduleApproved,
      defaultFeeVnd: Number(feeSetting?.value ?? 200000),
      isOperatorOverride: input.isOperatorOverride,
    });

    if (!evaluation.allowed) {
      return NextResponse.json(
        {
          error: evaluation.errors[0] ?? "Không đủ điều kiện dời lịch",
          evaluation,
        },
        { status: evaluation.requiresFeePayment ? 402 : 400 }
      );
    }

    // Commit reschedule in Serializable transaction & record reschedule_logs
    await prisma.$transaction(
      async (tx) => {
        const affectedSessions = activeSessions.filter((s) =>
          evaluation.affectedSequenceOrders.includes(s.sequenceOrder)
        );

        for (const oldSess of affectedSessions) {
          const isTarget = oldSess.id === input.targetSessionId;
          const nextSlot = isTarget
            ? {
                startUtc: new Date(input.proposedStartUtc),
                endUtc: new Date(input.proposedEndUtc),
                zoomId: input.proposedZoomId ?? oldSess.zoomId,
              }
            : (() => {
                const found = input.subsequentProposedSlots!.find(
                  (p) => p.sequenceOrder === oldSess.sequenceOrder
                )!;
                return {
                  startUtc: new Date(found.startUtc),
                  endUtc: new Date(found.endUtc),
                  zoomId: found.zoomId ?? oldSess.zoomId,
                };
              })();

          // Mark old session RESCHEDULED
          await tx.bookedSession.update({
            where: { id: oldSess.id },
            data: { attendanceStatus: "RESCHEDULED" },
          });

          // Create new session linked via rescheduledFromId
          const newSess = await tx.bookedSession.create({
            data: {
              enrollmentId: enrollment.id,
              sequenceOrder: oldSess.sequenceOrder,
              title: oldSess.title,
              sessionMode: oldSess.sessionMode,
              startTimeUtc: nextSlot.startUtc,
              endTimeUtc: nextSlot.endUtc,
              zoomId: nextSlot.zoomId,
              attendanceStatus: "PENDING",
              rescheduledFromId: oldSess.id,
            },
          });

          // Log freed staff slot for FR-16 reporting
          await tx.rescheduleLog.create({
            data: {
              enrollmentId: enrollment.id,
              actorId: input.actorId,
              oldSessionId: oldSess.id,
              newSessionId: newSess.id,
              freedStartUtc: oldSess.startTimeUtc!,
              freedEndUtc: oldSess.endTimeUtc!,
              freedStaffId: oldSess.assignments[0]?.staffId ?? null,
              isPaidReschedule: evaluation.isPaidReschedule,
              feeAmount: isTarget ? evaluation.feeAmount : 0,
              reallocatedStatus: "OPEN",
            },
          });
        }

        // Increment reschedule_used_count by 1 (Domino chain counts as 1 reschedule per FR-10)
        await tx.enrollment.update({
          where: { id: enrollment.id },
          data: {
            rescheduleUsedCount: { increment: 1 },
            paidRescheduleApproved: false, // consume approval token if used
          },
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
    );

    return NextResponse.json({
      rescheduled: true,
      requiresDominoReschedule: evaluation.requiresDominoReschedule,
      affectedSequenceOrders: evaluation.affectedSequenceOrders,
      isPaidReschedule: evaluation.isPaidReschedule,
      feeAmount: evaluation.feeAmount,
    });
  } catch (error) {
    return NextResponse.json(
      { error: "Lỗi khi thực hiện dời lịch", detail: String(error) },
      { status: 500 }
    );
  }
}
