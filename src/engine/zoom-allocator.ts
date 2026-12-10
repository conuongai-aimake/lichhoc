import type { TimeRange, ZoomRoomInput } from "./types";

const ZOOM_PADDING_MINUTES = 10;

function overlaps(aStart: Date, aEnd: Date, bStart: Date, bEnd: Date): boolean {
  return aStart.getTime() < bEnd.getTime() && bStart.getTime() < aEnd.getTime();
}

export interface ZoomAllocationResult {
  allocated: boolean;
  zoomRoom?: ZoomRoomInput;
  reason?: string;
  concurrentCount: number;
}

/**
 * SRS 4.3: Thuật toán Cấp phát Kho Link One Zoom
 * 1. Kiểm tra tổng số sự kiện đang diễn ra trong [t_start, t_end]. Nếu Count >= MAX_CONCURRENT_ZOOM -> Khóa khung giờ.
 * 2. Lọc link trong zoom_pool có capacity_tier >= requiredCapacity và không trùng lịch trong [t_start - 10p, t_end + 10p].
 * 3. Bin-Packing (Gom phòng): Ưu tiên chọn link Zoom vừa kết thúc một ca trước đó gần nhất thay vì mở link mới hoàn toàn.
 */
export function allocateZoomRoom(params: {
  slot: TimeRange;
  requiredCapacity: number;
  maxConcurrentZoom: number;
  zoomPool: ZoomRoomInput[];
  allActiveZoomEvents: TimeRange[];
}): ZoomAllocationResult {
  const { slot, requiredCapacity, maxConcurrentZoom, zoomPool, allActiveZoomEvents } = params;

  // Step 1: Check global concurrent Zoom cap
  const concurrentCount = allActiveZoomEvents.filter((evt) =>
    overlaps(slot.startUtc, slot.endUtc, evt.startUtc, evt.endUtc)
  ).length;

  if (concurrentCount >= maxConcurrentZoom) {
    return {
      allocated: false,
      concurrentCount,
      reason: `Đã đạt trần MAX_CONCURRENT_ZOOM (${concurrentCount}/${maxConcurrentZoom}) tại khung giờ này.`,
    };
  }

  // Step 2: Filter eligible rooms with ±10m padding
  const paddedStart = new Date(slot.startUtc.getTime() - ZOOM_PADDING_MINUTES * 60_000);
  const paddedEnd = new Date(slot.endUtc.getTime() + ZOOM_PADDING_MINUTES * 60_000);

  const candidates = zoomPool.filter((room) => {
    if (room.status !== "ACTIVE") return false;
    if (room.capacityTier < requiredCapacity) return false;
    const hasConflict = room.bookedRanges.some((r) =>
      overlaps(paddedStart, paddedEnd, r.startUtc, r.endUtc)
    );
    return !hasConflict;
  });

  if (candidates.length === 0) {
    return {
      allocated: false,
      concurrentCount,
      reason: `Không còn phòng One Zoom sức chứa >= ${requiredCapacity} trống (đã tính đệm ±10 phút).`,
    };
  }

  // Step 3: Bin-Packing — prefer smallest tier that fits, then most recently ended prior session
  const scoredCandidates = candidates.map((room) => {
    const priorEnds = room.bookedRanges
      .filter((r) => r.endUtc.getTime() <= paddedStart.getTime())
      .map((r) => r.endUtc.getTime());

    const mostRecentEndMs = priorEnds.length > 0 ? Math.max(...priorEnds) : null;
    const gapSinceLastUseMs =
      mostRecentEndMs !== null ? paddedStart.getTime() - mostRecentEndMs : Number.POSITIVE_INFINITY;

    return {
      room,
      hasPriorSession: mostRecentEndMs !== null,
      gapSinceLastUseMs,
    };
  });

  scoredCandidates.sort((a, b) => {
    // 1. Prefer smallest matching capacity tier so 300/500 rooms aren't wasted on 1:1
    if (a.room.capacityTier !== b.room.capacityTier) {
      return a.room.capacityTier - b.room.capacityTier;
    }
    // 2. Bin-packing: prefer a room that already had a prior session closest to this slot
    if (a.hasPriorSession !== b.hasPriorSession) {
      return a.hasPriorSession ? -1 : 1;
    }
    if (a.gapSinceLastUseMs !== b.gapSinceLastUseMs) {
      return a.gapSinceLastUseMs - b.gapSinceLastUseMs;
    }
    return a.room.id.localeCompare(b.room.id);
  });

  return {
    allocated: true,
    zoomRoom: scoredCandidates[0].room,
    concurrentCount,
  };
}
