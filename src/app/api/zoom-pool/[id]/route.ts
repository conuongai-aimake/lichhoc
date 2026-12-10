import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { encryptSecret } from "@/lib/crypto";
import { apiErrorResponse } from "@/lib/api-error";

const patchZoomSchema = z.object({
  label: z.string().min(2).optional(),
  meetingUrl: z.string().url().optional(),
  meetingId: z.string().min(4).optional(),
  passcode: z.string().min(1).optional(),
  hostKey: z.string().min(4).max(12).optional(),
  capacityTier: z.union([z.literal(100), z.literal(300), z.literal(500)]).optional(),
  status: z.enum(["ACTIVE", "INACTIVE", "ARCHIVED"]).optional(),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await req.json();
    const parsed = patchZoomSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Dữ liệu cập nhật phòng Zoom không hợp lệ" }, { status: 400 });
    }
    const { hostKey, ...rest } = parsed.data;
    const room = await prisma.zoomPool.update({
      where: { id },
      data: {
        ...rest,
        ...(hostKey ? { hostKeyEncrypted: encryptSecret(hostKey) } : {}),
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
    return NextResponse.json({ room });
  } catch (error) {
    return apiErrorResponse("ZOOM_UPDATE_FAILED", "Không thể cập nhật phòng One Zoom", 500, error);
  }
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    await prisma.zoomPool.delete({ where: { id } });
    return NextResponse.json({ deleted: true, id });
  } catch (error) {
    return apiErrorResponse("ZOOM_DELETE_FAILED", "Không thể xóa phòng One Zoom", 400, error);
  }
}
