import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { loadEnv } from "@/config/env";

const googleBusyWebhookSchema = z.object({
  channelId: z.string().min(1),
  busyBlocks: z.array(
    z.object({
      startUtc: z.string().datetime(),
      endUtc: z.string().datetime(),
      summary: z.string().optional(),
    })
  ),
});

/**
 * SRS FR-02 & NFR Google Calendar Latency (< 5 seconds):
 * Nhận Webhook sự kiện trạng thái Busy từ Google Calendar cá nhân của nhân sự và tự động khóa khung giờ.
 */
export async function POST(req: Request) {
  const startedAt = Date.now();
  try {
    const secret = req.headers.get("x-goog-channel-token");
    const expectedSecret = loadEnv().GOOGLE_WEBHOOK_SECRET;
    if (expectedSecret && secret && secret !== expectedSecret) {
      return NextResponse.json({ error: "Invalid webhook secret" }, { status: 401 });
    }

    const body = await req.json();
    const parsed = googleBusyWebhookSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid Google Calendar webhook payload" }, { status: 400 });
    }

    const profile = await prisma.staffProfile.findFirst({
      where: { calendarSyncChannelId: parsed.data.channelId },
    });

    if (!profile) {
      return NextResponse.json({ error: "Channel ID not registered" }, { status: 404 });
    }

    await prisma.staffProfile.update({
      where: { id: profile.id },
      data: { externalBusyBlocks: parsed.data.busyBlocks },
    });

    return NextResponse.json({
      synced: true,
      staffUserId: profile.userId,
      blocksLocked: parsed.data.busyBlocks.length,
      latencyMs: Date.now() - startedAt,
    });
  } catch (error) {
    return NextResponse.json(
      { error: "Webhook processing failed", detail: String(error) },
      { status: 500 }
    );
  }
}
