import { NextResponse } from "next/server";
import { z } from "zod";
import { lockCartResources } from "@/lib/lock";

const cartLockSchema = z.object({
  enrollmentId: z.string().min(1),
  resourceKeys: z.array(z.string().min(1)).min(1),
});

/**
 * SRS FR-07: Giữ chỗ tạm thời trong giỏ lịch 15 phút (Redis TTL).
 */
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = cartLockSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Dữ liệu giữ chỗ không hợp lệ" }, { status: 400 });
    }

    const result = await lockCartResources(parsed.data);
    if (!result.ok) {
      return NextResponse.json(
        {
          error: "Khung giờ hoặc nhân sự/phòng Zoom này đang được học viên khác giữ chỗ tạm thời.",
          conflictKey: result.conflictKey,
        },
        { status: 409 }
      );
    }

    return NextResponse.json({
      locked: true,
      expiresAtIso: result.expiresAtIso,
      ttlMinutes: 15,
    });
  } catch (error) {
    return NextResponse.json(
      { error: "Không thể khóa tạm giỏ lịch", detail: String(error) },
      { status: 500 }
    );
  }
}
