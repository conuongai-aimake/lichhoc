import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { syncWorkEventToSharedCalendar } from "@/lib/google-calendar";

const createMasterEventSchema = z.object({
  title: z.string().min(2),
  eventType: z.enum(["GROUP_RECURRING", "COHORT_EVENT"]),
  allowedTiers: z.array(z.enum(["COMMUNITY", "PRO", "ELITE"])).min(1),
  startTimeUtc: z.string().datetime(),
  endTimeUtc: z.string().datetime(),
  trainerIds: z.array(z.string()).default([]),
  zoomId: z.string().optional(),
  maxCapacity: z.number().int().min(1).max(1000).default(30),
});

export async function GET() {
  try {
    const events = await prisma.masterEvent.findMany({
      include: {
        zoom: {
          select: { id: true, label: true, meetingUrl: true, capacityTier: true },
        },
        _count: {
          select: { bookedSessions: true },
        },
      },
      orderBy: { startTimeUtc: "asc" },
    });
    return NextResponse.json({ events });
  } catch (error) {
    return NextResponse.json(
      { error: "Không thể tải danh sách sự kiện định kỳ", detail: String(error) },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = createMasterEventSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Dữ liệu sự kiện không hợp lệ", issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const event = await prisma.masterEvent.create({
      data: {
        ...parsed.data,
        startTimeUtc: new Date(parsed.data.startTimeUtc),
        endTimeUtc: new Date(parsed.data.endTimeUtc),
      },
      include: { zoom: { select: { meetingUrl: true, passcode: true } } },
    });

    const sharedCalendar = await syncWorkEventToSharedCalendar({
      title: event.title,
      category: event.eventType === "COHORT_EVENT" ? "COHORT_EVENT" : "GROUP_COACHING",
      startTimeUtc: event.startTimeUtc,
      endTimeUtc: event.endTimeUtc,
      location: event.zoom?.meetingUrl,
      descriptionLines: [
        `Loại sự kiện: ${event.eventType}`,
        `Gói được tham gia: ${parsed.data.allowedTiers.join(", ")}`,
        `Link One Zoom: ${event.zoom?.meetingUrl ?? "Chưa gán"} | Passcode: ${event.zoom?.passcode ?? "—"}`,
      ],
    });

    return NextResponse.json({ event, sharedCalendar }, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: "Không thể tạo sự kiện", detail: String(error) },
      { status: 500 }
    );
  }
}
