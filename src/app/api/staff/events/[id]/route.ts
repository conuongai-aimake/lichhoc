import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { cancelSharedCalendarEvent } from "@/lib/google-calendar";

const patchEventSchema = z.object({
  title: z.string().min(2).optional(),
  description: z.string().optional(),
  blocksBooking: z.boolean().optional(),
  countsTowardHealthRule: z.boolean().optional(),
  status: z.enum(["ACTIVE", "COMPLETED", "CANCELLED"]).optional(),
  startTimeUtc: z.string().datetime().optional(),
  endTimeUtc: z.string().datetime().optional(),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await req.json();
    const parsed = patchEventSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Dữ liệu cập nhật không hợp lệ", issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const { startTimeUtc, endTimeUtc, ...rest } = parsed.data;
    const event = await prisma.staffScheduleEvent.update({
      where: { id },
      data: {
        ...rest,
        ...(startTimeUtc ? { startTimeUtc: new Date(startTimeUtc) } : {}),
        ...(endTimeUtc ? { endTimeUtc: new Date(endTimeUtc) } : {}),
      },
    });

    return NextResponse.json({ event });
  } catch (error) {
    return NextResponse.json(
      { error: "Không thể cập nhật lịch sự kiện", detail: String(error) },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const updated = await prisma.staffScheduleEvent.update({
      where: { id },
      data: { status: "CANCELLED" },
    });
    const meta = (updated.metadata as Record<string, unknown> | null) ?? {};
    if (typeof meta.sharedCalendarEventId === "string") {
      await cancelSharedCalendarEvent(meta.sharedCalendarEventId);
    }
    return NextResponse.json({ cancelled: true, id });
  } catch (error) {
    return NextResponse.json(
      { error: "Không thể hủy lịch sự kiện", detail: String(error) },
      { status: 500 }
    );
  }
}
