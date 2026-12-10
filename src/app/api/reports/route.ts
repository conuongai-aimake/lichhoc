import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { hasReachedFiveHourCap } from "@/engine";
import { buildCsv, formatGmt7, VIETNAM_TIMEZONE } from "@/lib/timezone";

/**
 * SRS Mục 3.6: Phân hệ Báo cáo Quản trị (Cố định múi giờ Asia/Ho_Chi_Minh - GMT+7)
 * - type=staff-hours (FR-14)
 * - type=student-progress (FR-15)
 * - type=reschedule-gaps (FR-16)
 * Hỗ trợ xuất CSV chuẩn UTF-8 BOM cho Excel qua ?format=csv.
 */
export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const type = searchParams.get("type") ?? "staff-hours";
    const format = searchParams.get("format") ?? "json";

    if (type === "staff-hours") {
      const staffList = await prisma.user.findMany({
        where: { OR: [{ role: "STAFF" }, { staffProfile: { isNot: null } }] },
        include: {
          sessionTaskAssignments: {
            where: { bookedSession: { attendanceStatus: { not: "RESCHEDULED" } } },
            include: { bookedSession: true },
          },
        },
      });

      const rows = staffList.map((staff) => {
        let plannedOneOnOneHours = 0;
        let plannedGroupHours = 0;
        let actualTotalHours = 0;
        let totalOvertimeMinutes = 0;
        const shiftsByDayGmt7 = new Map<string, Array<{ startUtc: Date; endUtc: Date }>>();

        for (const a of staff.sessionTaskAssignments) {
          const plannedHrs = (a.endTimeUtc.getTime() - a.startTimeUtc.getTime()) / 3_600_000;
          if (a.bookedSession.sessionMode === "ONE_ON_ONE") plannedOneOnOneHours += plannedHrs;
          else plannedGroupHours += plannedHrs;

          const actualHrs =
            a.bookedSession.actualDurationMinutes !== null &&
            a.bookedSession.actualDurationMinutes !== undefined
              ? a.bookedSession.actualDurationMinutes / 60
              : plannedHrs;
          actualTotalHours += actualHrs;
          totalOvertimeMinutes += a.bookedSession.overtimeMinutes ?? 0;

          const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: VIETNAM_TIMEZONE }).format(
            a.startTimeUtc
          );
          const list = shiftsByDayGmt7.get(dayKey) ?? [];
          list.push({
            startUtc: a.startTimeUtc,
            endUtc: a.bookedSession.actualEndTimeUtc ?? a.endTimeUtc,
          });
          shiftsByDayGmt7.set(dayKey, list);
        }

        let fiveHourCapHits = 0;
        for (const dayShifts of shiftsByDayGmt7.values()) {
          if (hasReachedFiveHourCap(dayShifts)) fiveHourCapHits += 1;
        }

        const plannedHours = Number((plannedOneOnOneHours + plannedGroupHours).toFixed(2));
        const actualHours = Number(actualTotalHours.toFixed(2));
        return {
          staffId: staff.id,
          fullName: staff.fullName,
          email: staff.email,
          totalSessions: staff.sessionTaskAssignments.length,
          oneOnOneHours: Number(plannedOneOnOneHours.toFixed(2)),
          groupHours: Number(plannedGroupHours.toFixed(2)),
          plannedHours,
          actualHours,
          overtimeMinutes: totalOvertimeMinutes,
          fiveHourCapHits,
          utilizationPct: Math.min(100, Math.round((actualHours / 40) * 100)),
        };
      });

      if (format === "csv") {
        const csv = buildCsv(
          [
            "Nhân sự",
            "Email",
            "Tổng số buổi",
            "Giờ 1:1 (Kế hoạch)",
            "Giờ Group (Kế hoạch)",
            "Tổng giờ kế hoạch (Planned Hours)",
            "Tổng giờ thực tế (Actual Hours)",
            "Overtime (phút)",
            "Số lần chạm trần 5h/ngày",
            "Tỷ lệ lấp đầy (%)",
          ],
          rows.map((r) => [
            r.fullName,
            r.email,
            r.totalSessions,
            r.oneOnOneHours,
            r.groupHours,
            r.plannedHours,
            r.actualHours,
            r.overtimeMinutes,
            r.fiveHourCapHits,
            `${r.utilizationPct}%`,
          ])
        );
        return new NextResponse(csv, {
          headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": 'attachment; filename="bao-cao-gio-lam-nhan-su-gmt7.csv"',
          },
        });
      }

      return NextResponse.json({ timezone: VIETNAM_TIMEZONE, rows });
    }

    if (type === "student-progress") {
      const enrollments = await prisma.enrollment.findMany({
        include: {
          student: true,
          template: true,
          bookedSessions: {
            where: { attendanceStatus: { not: "RESCHEDULED" } },
            include: {
              zoom: { select: { meetingUrl: true } },
              assignments: { include: { staff: { select: { fullName: true } }, task: { select: { name: true } } } },
            },
            orderBy: { sequenceOrder: "asc" },
          },
        },
        orderBy: { createdAt: "desc" },
      });

      const rows = enrollments.flatMap((e) =>
        e.bookedSessions.map((s) => ({
          enrollmentId: e.id,
          studentName: e.student.fullName,
          studentEmail: e.student.email,
          programName: e.template.name,
          sequenceOrder: s.sequenceOrder,
          sessionTitle: s.title,
          startTimeGmt7: formatGmt7(s.startTimeUtc),
          tasks: s.assignments.map((a) => a.task.name).join(" + ") || "—",
          trainers: s.assignments.map((a) => a.staff.fullName).join(", ") || "—",
          zoomUrl: s.zoom?.meetingUrl ?? "—",
          attendanceStatus: s.attendanceStatus,
          rescheduleQuota: `${e.rescheduleUsedCount}/${e.template.freeRescheduleLimit}`,
        }))
      );

      if (format === "csv") {
        const csv = buildCsv(
          [
            "Học viên",
            "Email",
            "Gói",
            "Buổi",
            "Tên buổi",
            "Thời gian (GMT+7)",
            "Nội dung việc",
            "Nhân sự phụ trách",
            "Link Zoom",
            "Điểm danh",
            "Lượt dời lịch",
          ],
          rows.map((r) => [
            r.studentName,
            r.studentEmail,
            r.programName,
            r.sequenceOrder,
            r.sessionTitle,
            r.startTimeGmt7,
            r.tasks,
            r.trainers,
            r.zoomUrl,
            r.attendanceStatus,
            r.rescheduleQuota,
          ])
        );
        return new NextResponse(csv, {
          headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": 'attachment; filename="bao-cao-tien-do-hoc-vien-gmt7.csv"',
          },
        });
      }

      return NextResponse.json({ timezone: VIETNAM_TIMEZONE, rows });
    }

    // Default FR-16: reschedule-gaps
    const logs = await prisma.rescheduleLog.findMany({
      include: {
        enrollment: { include: { student: { select: { fullName: true, email: true } } } },
        freedStaff: { select: { fullName: true } },
        oldSession: { select: { title: true, sequenceOrder: true } },
      },
      orderBy: { createdAt: "desc" },
    });

    const rows = logs.map((l) => ({
      id: l.id,
      studentName: l.enrollment.student.fullName,
      sessionTitle: l.oldSession.title,
      freedStaffName: l.freedStaff?.fullName ?? "Chưa phân công",
      freedStartGmt7: formatGmt7(l.freedStartUtc),
      freedEndGmt7: formatGmt7(l.freedEndUtc),
      isPaidReschedule: l.isPaidReschedule,
      feeAmount: l.feeAmount,
      reallocatedStatus: l.reallocatedStatus,
    }));

    if (format === "csv") {
      const csv = buildCsv(
        [
          "Học viên",
          "Buổi bị dời",
          "Nhân sự bị trống lịch",
          "Bắt đầu trống (GMT+7)",
          "Kết thúc trống (GMT+7)",
          "Thu phí",
          "Số tiền (VND)",
          "Trạng thái lấp đầy",
        ],
        rows.map((r) => [
          r.studentName,
          r.sessionTitle,
          r.freedStaffName,
          r.freedStartGmt7,
          r.freedEndGmt7,
          r.isPaidReschedule ? "Có" : "Miễn phí",
          r.feeAmount,
          r.reallocatedStatus === "REALLOCATED" ? "Đã lấp đầy" : "Còn trống",
        ])
      );
      return new NextResponse(csv, {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": 'attachment; filename="bao-cao-lich-trong-do-doi-lich-gmt7.csv"',
        },
      });
    }

    return NextResponse.json({ timezone: VIETNAM_TIMEZONE, rows });
  } catch (error) {
    return NextResponse.json(
      { error: "Không thể xuất báo cáo", detail: String(error) },
      { status: 500 }
    );
  }
}
