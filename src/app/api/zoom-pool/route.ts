import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { encryptSecret } from "@/lib/crypto";
import { apiErrorResponse, parsePagination } from "@/lib/api-error";

const createZoomSchema = z.object({
  label: z.string().min(2),
  meetingUrl: z.string().url(),
  meetingId: z.string().min(4),
  passcode: z.string().min(1),
  hostKey: z.string().min(4).max(12),
  capacityTier: z.union([z.literal(100), z.literal(300), z.literal(500)]),
});

const updateSettingsSchema = z.object({
  maxConcurrentZoom: z.number().int().min(1).max(100),
});

export async function GET(req: Request) {
  try {
    const { limit, offset } = parsePagination(new URL(req.url).searchParams);
    const [rooms, total, maxConcurrentSetting] = await Promise.all([
      prisma.zoomPool.findMany({
        orderBy: [{ capacityTier: "asc" }, { label: "asc" }],
        select: {
          id: true,
          label: true,
          meetingUrl: true,
          meetingId: true,
          passcode: true,
          capacityTier: true,
          status: true,
          createdAt: true,
          // Never expose raw or encrypted host_key in general pool listing
        },
        take: limit,
        skip: offset,
      }),
      prisma.zoomPool.count(),
      prisma.systemSetting.findUnique({ where: { key: "MAX_CONCURRENT_ZOOM" } }),
    ]);

    return NextResponse.json({
      rooms,
      maxConcurrentZoom: Number(maxConcurrentSetting?.value ?? 5),
      pagination: { limit, offset, total },
    });
  } catch (error) {
    return apiErrorResponse("ZOOM_LIST_FAILED", "Không thể tải kho link One Zoom", 500, error);
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = createZoomSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Dữ liệu phòng Zoom không hợp lệ", issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const room = await prisma.zoomPool.create({
      data: {
        label: parsed.data.label,
        meetingUrl: parsed.data.meetingUrl,
        meetingId: parsed.data.meetingId,
        passcode: parsed.data.passcode,
        hostKeyEncrypted: encryptSecret(parsed.data.hostKey),
        capacityTier: parsed.data.capacityTier,
      },
      select: {
        id: true,
        label: true,
        meetingUrl: true,
        meetingId: true,
        passcode: true,
        capacityTier: true,
        status: true,
      },
    });

    return NextResponse.json({ room }, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: "Không thể thêm phòng One Zoom", detail: String(error) },
      { status: 500 }
    );
  }
}

export async function PATCH(req: Request) {
  try {
    const body = await req.json();
    const parsed = updateSettingsSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "MAX_CONCURRENT_ZOOM không hợp lệ" }, { status: 400 });
    }

    const setting = await prisma.systemSetting.upsert({
      where: { key: "MAX_CONCURRENT_ZOOM" },
      update: { value: String(parsed.data.maxConcurrentZoom) },
      create: { key: "MAX_CONCURRENT_ZOOM", value: String(parsed.data.maxConcurrentZoom) },
    });

    return NextResponse.json({ maxConcurrentZoom: Number(setting.value) });
  } catch (error) {
    return NextResponse.json(
      { error: "Không thể cập nhật MAX_CONCURRENT_ZOOM", detail: String(error) },
      { status: 500 }
    );
  }
}
