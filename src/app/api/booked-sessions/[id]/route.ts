import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { apiErrorResponse } from "@/lib/api-error";
import { getDb } from "@/lib/db";
import { acquireDistributedLock, releaseDistributedLock } from "@/lib/lock";
import { cancelSharedCalendarEvent, syncWorkEventToSharedCalendar } from "@/lib/google-calendar";
import { SESSION_COOKIE_NAME, userHasAnyRole, verifySessionToken } from "@/lib/session";

const patchSessionSchema = z.object({
  title: z.string().min(2).max(200).optional(),
  zoomId: z.string().nullable().optional(),
  staffId: z.string().min(1).nullable().optional(),
  attendanceStatus: z
    .enum(["PENDING", "PENDING_CONFIRMATION", "COMPLETED", "NO_SHOW"])
    .optional(),
});

async function requireInternalStaff(req: NextRequest) {
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  const user = await verifySessionToken(token);
  if (!user || !userHasAnyRole(user, ["ADMIN", "OPERATOR", "STAFF"])) {
    return null;
  }
  return user;
}

/**
 * Sửa thông tin buổi học đã lên lịch của học viên (Tiêu đề, Phòng Zoom, Giảng viên phụ trách, Trạng thái).
 */
export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requireInternalStaff(req);
    if (!actor) {
      return NextResponse.json(
        { code: "FORBIDDEN", error: "Chỉ Quản trị viên, CSKH hoặc Giảng viên mới có quyền chỉnh sửa lịch học viên." },
        { status: 403 }
      );
    }

    const { id } = await context.params;
    const body = await req.json();
    const parsed = patchSessionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { code: "INVALID_INPUT", error: "Dữ liệu cập nhật buổi học không hợp lệ", issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const prisma = getDb();
    const existing = await prisma.bookedSession.findUnique({
      where: { id },
      include: {
        assignments: true,
        enrollment: {
          include: {
            template: {
              include: { templateSessions: true },
            },
          },
        },
      },
    });
    if (!existing) {
      return NextResponse.json({ code: "NOT_FOUND", error: "Không tìm thấy buổi học." }, { status: 404 });
    }

    const data = parsed.data;

    // Nếu buổi học chưa có bản ghi phân công nào (Chưa gán GV) mà Admin/Staff chọn Giảng viên, tìm task mặc định để tạo mới phân công
    let fallbackTaskIds: string[] = [];
    if (data.staffId && existing.assignments.length === 0 && existing.startTimeUtc && existing.endTimeUtc) {
      const tplSession = existing.enrollment.template.templateSessions.find(
        (ts) => ts.sequenceOrder === existing.sequenceOrder
      );
      if (tplSession && Array.isArray(tplSession.taskIds) && (tplSession.taskIds as string[]).length > 0) {
        fallbackTaskIds = tplSession.taskIds as string[];
      } else {
        const firstTask = await prisma.taskLibrary.findFirst({ select: { id: true } });
        if (firstTask) fallbackTaskIds = [firstTask.id];
      }
    }
    const lockKey = `session:edit:${id}`;
    const lock = await acquireDistributedLock(lockKey, 15);
    if (!lock.acquired) {
      return NextResponse.json(
        { code: "LOCKED", error: "Buổi học đang được cập nhật bởi thao tác khác. Vui lòng thử lại." },
        { status: 409 }
      );
    }

    try {
      const batchOps = [];

      batchOps.push(
        prisma.bookedSession.update({
          where: { id },
          data: {
            ...(data.title !== undefined ? { title: data.title.trim() } : {}),
            ...(data.zoomId !== undefined ? { zoomId: data.zoomId || null } : {}),
            ...(data.attendanceStatus !== undefined
              ? {
                  attendanceStatus: data.attendanceStatus,
                  ...(data.attendanceStatus === "COMPLETED" || data.attendanceStatus === "NO_SHOW"
                    ? { completedById: actor.userId, completedAtUtc: new Date() }
                    : {}),
                }
              : {}),
          },
        })
      );

      if (data.staffId) {
        if (existing.assignments.length > 0) {
          batchOps.push(
            prisma.sessionTaskAssignment.updateMany({
              where: { bookedSessionId: id },
              data: { staffId: data.staffId },
            })
          );
        } else if (existing.startTimeUtc && existing.endTimeUtc && fallbackTaskIds.length > 0) {
          for (const taskId of fallbackTaskIds) {
            batchOps.push(
              prisma.sessionTaskAssignment.create({
                data: {
                  bookedSessionId: id,
                  taskId,
                  staffId: data.staffId,
                  startTimeUtc: existing.startTimeUtc,
                  endTimeUtc: existing.endTimeUtc,
                },
              })
            );
          }
        }
      }

      batchOps.push(
        prisma.auditLog.create({
          data: {
            actorId: actor.userId,
            action: "SESSION_UPDATED",
            targetType: "BOOKED_SESSION",
            targetId: id,
            details: {
              title: data.title ?? existing.title,
              zoomId: data.zoomId !== undefined ? data.zoomId : existing.zoomId,
              staffId: data.staffId ?? null,
              attendanceStatus: data.attendanceStatus ?? existing.attendanceStatus,
            },
          },
        })
      );

      await prisma.$transaction(batchOps);
    } finally {
      await releaseDistributedLock(lockKey, lock.token);
    }

    // Đồng bộ lại thông tin mới lên Freedom – Lịch chung
    const updated = await prisma.bookedSession.findUnique({
      where: { id },
      include: {
        zoom: { select: { id: true, label: true, meetingUrl: true, passcode: true } },
        enrollment: {
          include: {
            student: { select: { id: true, fullName: true, email: true } },
          },
        },
        assignments: {
          include: {
            staff: { select: { id: true, fullName: true, email: true } },
            task: { select: { id: true, name: true } },
          },
        },
      },
    });

    if (updated?.startTimeUtc && updated?.endTimeUtc) {
      const trainerNames = Array.from(new Set(updated.assignments.map((a) => a.staff.fullName)));
      const trainerEmails = Array.from(new Set(updated.assignments.map((a) => a.staff.email)));
      const taskNames = updated.assignments.map((a) => a.task.name);
      try {
        const calRes = await syncWorkEventToSharedCalendar({
          sourceKey: `booked:${updated.id}`,
          title: `${updated.title} — HV: ${updated.enrollment.student.fullName}${trainerNames.length ? ` | GV: ${trainerNames.join(", ")}` : ""}`,
          category: updated.sessionMode === "GROUP_RECURRING" ? "GROUP_COACHING" : "COACHING_1_1",
          startTimeUtc: updated.startTimeUtc,
          endTimeUtc: updated.endTimeUtc,
          location: updated.zoom?.meetingUrl ?? undefined,
          descriptionLines: [
            `Học viên: ${updated.enrollment.student.fullName} (${updated.enrollment.student.email})`,
            trainerNames.length ? `Giảng viên phụ trách: ${trainerNames.join(", ")}` : "",
            taskNames.length ? `Hạng mục công việc: ${taskNames.join(" -> ")}` : "",
            updated.zoom
              ? `Link One Zoom: ${updated.zoom.meetingUrl} | Passcode: ${updated.zoom.passcode}`
              : "",
            `Lưu ý: Host Key chỉ hiển thị riêng cho Giảng viên tại Cổng Giảng viên.`,
          ].filter(Boolean),
          attendeeEmails: [updated.enrollment.student.email, ...trainerEmails],
        });
        if (calRes.eventId && calRes.eventId !== updated.trainerCalendarEventId) {
          await prisma.bookedSession.update({
            where: { id: updated.id },
            data: { trainerCalendarEventId: calRes.eventId },
          });
        }
      } catch (calErr) {
        console.warn(
          `[SESSION_EDIT_CALENDAR_WARN] sessionId=${updated.id} error=${calErr instanceof Error ? calErr.message : String(calErr)}`
        );
      }
    }

    return NextResponse.json({ updated: true, session: updated });
  } catch (error) {
    return apiErrorResponse("SESSION_UPDATE_FAILED", "Không thể cập nhật thông tin buổi học.", 500, error);
  }
}

/**
 * Xóa lịch buổi học chưa tham gia của học viên:
 * - Chặn tuyệt đối nếu buổi học đã hoàn thành (COMPLETED) hoặc đã điểm danh vắng (NO_SHOW).
 * - Đưa buổi học về trạng thái chưa chọn khung giờ (startTimeUtc = null, gỡ phân công/Zoom) & mở lại `isInitialBooked = false`
 *   để Magic Link của học viên lập tức cập nhật và cho phép đặt lại lịch mới.
 * - Gỡ sự kiện khỏi Freedom – Lịch chung và ghi AuditLog.
 */
export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requireInternalStaff(req);
    if (!actor) {
      return NextResponse.json(
        { code: "FORBIDDEN", error: "Chỉ Quản trị viên, CSKH hoặc Giảng viên mới có quyền xóa lịch học viên." },
        { status: 403 }
      );
    }

    const { id } = await context.params;
    const prisma = getDb();
    const existing = await prisma.bookedSession.findUnique({
      where: { id },
      include: {
        enrollment: { include: { student: { select: { fullName: true, email: true } } } },
      },
    });

    if (!existing) {
      return NextResponse.json({ code: "NOT_FOUND", error: "Không tìm thấy buổi học cần xóa." }, { status: 404 });
    }

    // Chỉ cho phép xóa lịch của buổi học học viên CHƯA THAM GIA
    if (existing.attendanceStatus === "COMPLETED" || existing.attendanceStatus === "NO_SHOW") {
      return NextResponse.json(
        {
          code: "CANNOT_DELETE_ATTENDED_SESSION",
          error:
            "Chỉ được xóa lịch của buổi học học viên chưa tham gia. Buổi học đã hoàn thành hoặc đã điểm danh không thể xóa.",
        },
        { status: 400 }
      );
    }

    const lockKey = `session:delete:${id}`;
    const lock = await acquireDistributedLock(lockKey, 15);
    if (!lock.acquired) {
      return NextResponse.json(
        { code: "LOCKED", error: "Buổi học đang được xử lý. Vui lòng thử lại." },
        { status: 409 }
      );
    }

    try {
      await prisma.$transaction([
        prisma.sessionTaskAssignment.deleteMany({ where: { bookedSessionId: id } }),
        prisma.reminderLog.deleteMany({ where: { bookedSessionId: id } }),
        prisma.bookedSession.update({
          where: { id },
          data: {
            startTimeUtc: null,
            endTimeUtc: null,
            actualEndTimeUtc: null,
            plannedDurationMinutes: null,
            actualDurationMinutes: null,
            overtimeMinutes: 0,
            overtimeOverlapAlert: false,
            zoomId: null,
            masterEventId: null,
            studentCalendarEventId: null,
            trainerCalendarEventId: null,
            attendanceStatus: "PENDING",
          },
        }),
        prisma.enrollment.update({
          where: { id: existing.enrollmentId },
          data: {
            isInitialBooked: false,
            status: "PENDING_BOOKING",
          },
        }),
        prisma.auditLog.create({
          data: {
            actorId: actor.userId,
            action: "SESSION_CLEARED_FOR_REBOOK",
            targetType: "BOOKED_SESSION",
            targetId: id,
            details: {
              title: existing.title,
              sequenceOrder: existing.sequenceOrder,
              studentName: existing.enrollment.student.fullName,
              clearedStartTimeUtc: existing.startTimeUtc?.toISOString() ?? null,
            },
          },
        }),
      ]);
    } finally {
      await releaseDistributedLock(lockKey, lock.token);
    }

    if (existing.trainerCalendarEventId) {
      try {
        await cancelSharedCalendarEvent(existing.trainerCalendarEventId);
      } catch (calErr) {
        console.warn(
          `[SESSION_DELETE_CALENDAR_WARN] eventId=${existing.trainerCalendarEventId} error=${calErr instanceof Error ? calErr.message : String(calErr)}`
        );
      }
    }

    return NextResponse.json({ deleted: true, id, reopenedMagicLink: true });
  } catch (error) {
    return apiErrorResponse("SESSION_DELETE_FAILED", "Không thể xóa buổi học.", 500, error);
  }
}
