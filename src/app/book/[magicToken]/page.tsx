"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import {
  Globe,
  Clock,
  CheckCircle2,
  AlertTriangle,
  Calendar,
  RefreshCw,
  CreditCard,
  ShoppingBag,
  ChevronUp,
  ChevronDown,
} from "lucide-react";

interface BookedSessionItem {
  id: string;
  sequenceOrder: number;
  title: string;
  sessionMode: string;
  startTimeUtc: string | null;
  endTimeUtc: string | null;
  attendanceStatus: string;
  zoom?: { label: string; meetingUrl: string; passcode: string } | null;
}

interface EnrollmentData {
  id: string;
  startDate: string;
  endDate: string;
  isInitialBooked: boolean;
  rescheduleUsedCount: number;
  paidRescheduleApproved: boolean;
  student: { id: string; fullName: string; email: string };
  template: {
    name: string;
    tier: string;
    maxSessionsPerWeek: number;
    minHoursBetweenSessions: number;
    freeRescheduleLimit: number;
  };
  bookedSessions: BookedSessionItem[];
}

interface SlotOption {
  startUtc: string;
  endUtc: string;
  totalScore?: number;
  zoomId?: string | null;
  zoomLabel?: string;
  masterEventId?: string | null;
  assignments?: Array<{
    taskId: string;
    staffId: string;
    staffName: string;
    startUtc: string;
    endUtc: string;
  }>;
}

export default function StudentBookingPage() {
  const params = useParams<{ magicToken: string }>();
  const magicToken = params?.magicToken ?? "";
  const [browserTz, setBrowserTz] = useState("Asia/Ho_Chi_Minh");
  const [enrollment, setEnrollment] = useState<EnrollmentData | null>(null);
  const [activeOrder, setActiveOrder] = useState<number>(1);
  const [slots, setSlots] = useState<SlotOption[]>([]);
  const [cart, setCart] = useState<Record<number, SlotOption>>({});
  const [cartExpiresAt, setCartExpiresAt] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);

  // Interactive Reschedule / Domino state (FR-08, FR-09, FR-10)
  const [rescheduleTarget, setRescheduleTarget] = useState<BookedSessionItem | null>(null);
  const [proposedStartLocal, setProposedStartLocal] = useState("");
  const [dominoSlots, setDominoSlots] = useState<Record<number, string>>({});
  const [submittingReschedule, setSubmittingReschedule] = useState(false);

  async function refreshEnrollment() {
    if (!magicToken) return;
    const data = await fetch(`/api/booking/magic/${magicToken}`).then((r) => r.json());
    if (data.enrollment) setEnrollment(data.enrollment);
    else setMessage(data.error ?? "Không tìm thấy hồ sơ đặt lịch cho Magic Link này.");
  }

  useEffect(() => {
    setBrowserTz(Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Ho_Chi_Minh");
    refreshEnrollment().catch(() => setMessage("Không thể kết nối máy chủ."));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [magicToken]);

  async function scanSlots(sequenceOrder: number) {
    if (!enrollment) return;
    setActiveOrder(sequenceOrder);
    setLoadingSlots(true);
    setMessage("");
    try {
      const prevSlot = cart[sequenceOrder - 1];
      const windowStart = prevSlot
        ? new Date(
            new Date(prevSlot.endUtc).getTime() +
              enrollment.template.minHoursBetweenSessions * 3_600_000
          )
        : new Date(Math.max(Date.now() + 2 * 3_600_000, new Date(enrollment.startDate).getTime()));

      const windowEnd = new Date(
        Math.min(windowStart.getTime() + 14 * 86_400_000, new Date(enrollment.endDate).getTime())
      );

      const res = await fetch("/api/booking/availability", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          enrollmentId: enrollment.id,
          sequenceOrder,
          windowStartUtc: windowStart.toISOString(),
          windowEndUtc: windowEnd.toISOString(),
        }),
      });
      const data = await res.json();
      setSlots(data.slots ?? []);
    } finally {
      setLoadingSlots(false);
    }
  }

  async function pickSlot(order: number, slot: SlotOption) {
    if (!enrollment) return;
    const lockRes = await fetch("/api/booking/cart-lock", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        enrollmentId: enrollment.id,
        resourceKeys: [`slot:${order}:${slot.startUtc}:${slot.zoomId ?? "group"}`],
      }),
    });
    const lockData = await lockRes.json();
    if (!lockRes.ok) {
      setMessage(lockData.error ?? "Khung giờ đang có người giữ chỗ.");
      return;
    }

    setCart((prev) => ({ ...prev, [order]: slot }));
    setCartExpiresAt(lockData.expiresAtIso);
    setMessage(`Đã giữ chỗ tạm thời Buổi ${order} trong 15 phút (Redis TTL).`);
  }

  async function confirmFullBatch() {
    if (!enrollment) return;
    const selections = enrollment.bookedSessions.map((s) => {
      const chosen = cart[s.sequenceOrder];
      return {
        sequenceOrder: s.sequenceOrder,
        startUtc: chosen.startUtc,
        endUtc: chosen.endUtc,
        zoomId: chosen.zoomId ?? null,
        masterEventId: chosen.masterEventId ?? null,
        assignments: (chosen.assignments ?? []).map((a) => ({
          taskId: a.taskId,
          staffId: a.staffId,
          startUtc: a.startUtc,
          endUtc: a.endUtc,
        })),
      };
    });

    const res = await fetch("/api/booking/confirm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enrollmentId: enrollment.id, selections }),
    });
    const data = await res.json();
    if (res.ok) {
      setMessage("Chốt trọn gói toàn bộ lịch học thành công & đã đồng bộ Google Calendar!");
      await refreshEnrollment();
    } else {
      setMessage(data.errors?.join(" | ") ?? data.error ?? "Không thể xác nhận lịch");
    }
  }

  // Check whether moving rescheduleTarget to proposedStartLocal triggers Domino (FR-09)
  const subsequentSessions =
    enrollment && rescheduleTarget
      ? enrollment.bookedSessions.filter((s) => s.sequenceOrder > rescheduleTarget.sequenceOrder)
      : [];

  const originalDurationMs =
    rescheduleTarget?.startTimeUtc && rescheduleTarget?.endTimeUtc
      ? new Date(rescheduleTarget.endTimeUtc).getTime() -
        new Date(rescheduleTarget.startTimeUtc).getTime()
      : 60 * 60_000;

  const nextSession = subsequentSessions[0];
  const minGapMs = (enrollment?.template.minHoursBetweenSessions ?? 24) * 3_600_000;
  const triggersDomino = Boolean(
    proposedStartLocal &&
      nextSession?.startTimeUtc &&
      new Date(proposedStartLocal).getTime() + originalDurationMs + minGapMs >
        new Date(nextSession.startTimeUtc).getTime()
  );

  async function submitReschedule(e: React.FormEvent) {
    e.preventDefault();
    if (!enrollment || !rescheduleTarget || !proposedStartLocal) return;
    setSubmittingReschedule(true);
    setMessage("");

    try {
      const propStart = new Date(proposedStartLocal);
      const propEnd = new Date(propStart.getTime() + originalDurationMs);

      const subsequentProposedSlots = triggersDomino
        ? subsequentSessions
            .filter((s) => dominoSlots[s.sequenceOrder])
            .map((s) => {
              const sDur =
                s.startTimeUtc && s.endTimeUtc
                  ? new Date(s.endTimeUtc).getTime() - new Date(s.startTimeUtc).getTime()
                  : 60 * 60_000;
              const st = new Date(dominoSlots[s.sequenceOrder]);
              return {
                sequenceOrder: s.sequenceOrder,
                startUtc: st.toISOString(),
                endUtc: new Date(st.getTime() + sDur).toISOString(),
              };
            })
        : undefined;

      const res = await fetch("/api/reschedule", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          enrollmentId: enrollment.id,
          actorId: enrollment.student.id,
          targetSessionId: rescheduleTarget.id,
          proposedStartUtc: propStart.toISOString(),
          proposedEndUtc: propEnd.toISOString(),
          subsequentProposedSlots,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setMessage(
          data.requiresDominoReschedule
            ? `Đã hoàn tất Dời lịch dây chuyền (Domino) cho các buổi: ${data.affectedSequenceOrders.join(", ")}!`
            : `Đã dời Buổi ${rescheduleTarget.sequenceOrder} thành công!`
        );
        setRescheduleTarget(null);
        setProposedStartLocal("");
        setDominoSlots({});
        await refreshEnrollment();
      } else {
        setMessage(data.error ?? "Không thể thực hiện dời lịch");
      }
    } finally {
      setSubmittingReschedule(false);
    }
  }

  const totalSessions = enrollment?.bookedSessions.length ?? 0;
  const selectedCount = Object.keys(cart).length;
  const canConfirmAll = totalSessions > 0 && selectedCount === totalSessions;
  const isOverFreeQuota =
    enrollment !== null &&
    enrollment.rescheduleUsedCount >= enrollment.template.freeRescheduleLimit;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            Đặt Lịch Trọn Gói &amp; Quản Lý Lịch Học (Student Portal)
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            FR-06..10: Tự nhận múi giờ trình duyệt, đặt trọn gói Buổi 1 → N, giữ chỗ 15 phút &amp; Dời lịch Domino.
          </p>
        </div>
        <div className="flex items-center gap-2 rounded-xl bg-sky-50 border border-sky-200 px-3 py-2 text-xs text-sky-900">
          <Globe className="h-4 w-4 text-sky-600" />
          <span>
            Múi giờ trình duyệt: <strong>{browserTz}</strong>
          </span>
        </div>
      </div>

      {message && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm text-indigo-900">
          {message}
        </div>
      )}

      {!enrollment ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
          Liên kết đặt lịch (Magic Link) không hợp lệ hoặc đã hết hạn. Vui lòng liên hệ bộ phận hỗ
          trợ để được cấp lại Magic Link cá nhân của bạn.
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-3 pb-24 lg:pb-0">
          {/* Cột phải trên Desktop (Sticky Schedule Cart), ẩn trong Bottom Drawer trên Mobile */}
          <div className="hidden lg:block lg:order-2 space-y-3 lg:sticky lg:top-20 lg:self-start">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="text-sm font-bold text-slate-900">{enrollment.student.fullName}</div>
              <div className="text-xs text-slate-500">{enrollment.template.name}</div>
              <div className="mt-2 text-xs text-slate-600">
                Hạn gói: {enrollment.startDate.slice(0, 10)} → {enrollment.endDate.slice(0, 10)}
              </div>
              <div className="mt-1 text-xs text-slate-600">
                Lượt đổi lịch miễn phí:{" "}
                <strong className={isOverFreeQuota ? "text-amber-700" : "text-emerald-700"}>
                  {enrollment.rescheduleUsedCount}/{enrollment.template.freeRescheduleLimit}
                </strong>
              </div>
              {cartExpiresAt && !enrollment.isInitialBooked && (
                <div className="mt-3 flex items-center gap-1.5 rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs font-medium text-amber-800">
                  <Clock className="h-3.5 w-3.5" />
                  Giữ chỗ giỏ lịch đến {new Date(cartExpiresAt).toLocaleTimeString("vi-VN")}
                </div>
              )}
            </div>

            <div className="space-y-2">
              {enrollment.bookedSessions.map((s) => {
                const picked = cart[s.sequenceOrder];
                return (
                  <button
                    key={s.id}
                    onClick={() => !enrollment.isInitialBooked && scanSlots(s.sequenceOrder)}
                    className={`w-full text-left rounded-xl border p-3.5 transition ${
                      activeOrder === s.sequenceOrder
                        ? "border-indigo-500 bg-indigo-50/50"
                        : "border-slate-200 bg-white hover:border-slate-300"
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs font-bold text-slate-900">
                      <span>Buổi {s.sequenceOrder}</span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px]">
                        {s.sessionMode}
                      </span>
                    </div>
                    <div className="text-xs text-slate-600 mt-0.5">{s.title}</div>
                    {s.startTimeUtc ? (
                      <div className="mt-1.5 flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {new Date(s.startTimeUtc).toLocaleString("vi-VN", { timeZone: browserTz })}
                      </div>
                    ) : picked ? (
                      <div className="mt-1.5 text-[11px] font-semibold text-indigo-700">
                        Đã chọn: {new Date(picked.startUtc).toLocaleString("vi-VN", { timeZone: browserTz })}
                      </div>
                    ) : (
                      <div className="mt-1.5 text-[11px] text-amber-600">Chưa chọn khung giờ</div>
                    )}
                  </button>
                );
              })}
            </div>

            {!enrollment.isInitialBooked && (
              <button
                disabled={!canConfirmAll}
                onClick={confirmFullBatch}
                className={`w-full rounded-xl py-3 text-sm font-bold text-white transition ${
                  canConfirmAll
                    ? "bg-indigo-600 hover:bg-indigo-700 shadow-sm"
                    : "bg-slate-300 cursor-not-allowed"
                }`}
              >
                Xác nhận toàn bộ lịch ({selectedCount}/{totalSessions} buổi)
              </button>
            )}
          </div>

          <div className="lg:col-span-2 lg:order-1 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            {enrollment.isInitialBooked ? (
              <div className="space-y-4">
                <div className="flex items-center gap-2 text-emerald-700 font-bold">
                  <CheckCircle2 className="h-5 w-5" />
                  Bạn đã hoàn tất đặt lịch trọn gói {totalSessions} buổi!
                </div>
                <p className="text-xs text-slate-600">
                  Quy tắc Dời lịch (FR-08 &amp; FR-09): Chỉ mở trước giờ học tối thiểu 24 giờ. Nếu
                  mốc mới vượt qua Buổi kế tiếp, hệ thống tự động kích hoạt Dời lịch dây chuyền
                  (Domino).
                </p>

                <div className="divide-y divide-slate-100">
                  {enrollment.bookedSessions.map((s) => {
                    const isWithin24h =
                      s.startTimeUtc &&
                      new Date(s.startTimeUtc).getTime() - Date.now() < 24 * 3_600_000;
                    return (
                      <div key={s.id} className="py-3 flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-sm font-semibold text-slate-900">{s.title}</div>
                          <div className="text-xs text-slate-600">
                            {s.startTimeUtc
                              ? new Date(s.startTimeUtc).toLocaleString("vi-VN", {
                                  timeZone: browserTz,
                                })
                              : "—"}
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          {s.zoom && (
                            <a
                              href={s.zoom.meetingUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="rounded-lg bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-700"
                            >
                              Vào Zoom (Pass: {s.zoom.passcode})
                            </a>
                          )}
                          {s.startTimeUtc && s.endTimeUtc && (
                            <a
                              href={`https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(
                                s.title
                              )}&dates=${new Date(s.startTimeUtc)
                                .toISOString()
                                .replace(/[-:]/g, "")
                                .replace(/\.\d{3}Z$/, "Z")}/${new Date(s.endTimeUtc)
                                .toISOString()
                                .replace(/[-:]/g, "")
                                .replace(/\.\d{3}Z$/, "Z")}&details=${encodeURIComponent(
                                `Link Zoom: ${s.zoom?.meetingUrl ?? "Đang cập nhật"}\nPasscode: ${s.zoom?.passcode ?? "—"}`
                              )}&location=${encodeURIComponent(s.zoom?.meetingUrl ?? "")}`}
                              target="_blank"
                              rel="noreferrer"
                              className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                            >
                              + Thêm vào Google Calendar
                            </a>
                          )}
                          {isWithin24h ? (
                            <span className="inline-flex items-center gap-1 rounded-lg bg-rose-50 px-2.5 py-1.5 text-xs text-rose-700">
                              <AlertTriangle className="h-3.5 w-3.5" />
                              Khóa dời (&lt;24h) — Liên hệ CSKH
                            </span>
                          ) : (
                            <button
                              onClick={() => {
                                setRescheduleTarget(s);
                                setProposedStartLocal("");
                                setDominoSlots({});
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-indigo-300 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                            >
                              <RefreshCw className="h-3.5 w-3.5" />
                              Dời lịch
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {rescheduleTarget && (
                  <form
                    onSubmit={submitReschedule}
                    className="mt-4 rounded-2xl border border-indigo-200 bg-indigo-50/40 p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-bold text-indigo-950">
                        Dời lịch: Buổi {rescheduleTarget.sequenceOrder} — {rescheduleTarget.title}
                      </h3>
                      <button
                        type="button"
                        onClick={() => setRescheduleTarget(null)}
                        className="text-xs text-slate-500 hover:text-slate-800"
                      >
                        Đóng
                      </button>
                    </div>

                    {isOverFreeQuota && !enrollment.paidRescheduleApproved && (
                      <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 flex items-start gap-2">
                        <CreditCard className="h-4 w-4 shrink-0 mt-0.5 text-amber-700" />
                        <div>
                          <strong>Phí đổi lịch từ lượt thứ {enrollment.template.freeRescheduleLimit + 1} (FR-10):</strong>{" "}
                          Bạn đã dùng hết {enrollment.template.freeRescheduleLimit} lượt miễn phí. Vui
                          lòng thanh toán phí <strong>200.000 VND</strong> (nội dung:{" "}
                          <code>DOILICH {enrollment.id.slice(0, 8)}</code>) và báo CSKH bấm{" "}
                          <em>&ldquo;Duyệt đã thu phí&rdquo;</em> trước khi xác nhận.
                        </div>
                      </div>
                    )}

                    <div>
                      <label className="block text-xs font-semibold text-slate-700">
                        Chọn thời gian mới cho Buổi {rescheduleTarget.sequenceOrder}
                      </label>
                      <input
                        type="datetime-local"
                        required
                        value={proposedStartLocal}
                        onChange={(e) => setProposedStartLocal(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                      />
                    </div>

                    {triggersDomino && (
                      <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 space-y-2.5">
                        <div className="text-xs font-bold text-rose-800">
                          Kích hoạt Quy tắc Domino (FR-09): Mốc mới vượt/trùng Buổi{" "}
                          {nextSession?.sequenceOrder}. Vui lòng chọn lại lịch tăng dần cho toàn bộ
                          các buổi phía sau (≤ {enrollment.endDate.slice(0, 10)}):
                        </div>
                        {subsequentSessions.map((sub) => (
                          <div key={sub.id}>
                            <label className="block text-xs font-medium text-rose-900">
                              Buổi {sub.sequenceOrder}: {sub.title}
                            </label>
                            <input
                              type="datetime-local"
                              required
                              value={dominoSlots[sub.sequenceOrder] ?? ""}
                              onChange={(e) =>
                                setDominoSlots((prev) => ({
                                  ...prev,
                                  [sub.sequenceOrder]: e.target.value,
                                }))
                              }
                              className="mt-1 w-full rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-sm"
                            />
                          </div>
                        ))}
                      </div>
                    )}

                    <button
                      disabled={submittingReschedule}
                      className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700"
                    >
                      {submittingReschedule
                        ? "Đang xử lý..."
                        : triggersDomino
                        ? "Xác nhận Dời lịch Dây chuyền (Domino)"
                        : "Xác nhận Dời lịch"}
                    </button>
                  </form>
                )}
              </div>
            ) : (
              <div>
                <div className="flex items-center justify-between mb-4">
                  <h2 className="font-bold text-slate-900 flex items-center gap-2">
                    <Calendar className="h-4 w-4 text-indigo-600" />
                    Khung giờ gợi ý cho Buổi {activeOrder} (xếp hạng Zero-Gap)
                  </h2>
                  <button
                    onClick={() => scanSlots(activeOrder)}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Quét lịch trống
                  </button>
                </div>

                {loadingSlots ? (
                  <p className="py-8 text-sm text-slate-500">
                    Đang chạy thuật toán 5h/1.5h, Zero-Gap &amp; One Zoom Bin-Packing...
                  </p>
                ) : slots.length === 0 ? (
                  <p className="py-8 text-sm text-slate-500">
                    Bấm vào một buổi bên trái hoặc nút &ldquo;Quét lịch trống&rdquo; để xem các khung giờ khả dụng.
                  </p>
                ) : (
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {slots.map((slot, idx) => (
                      <button
                        key={`${slot.startUtc}-${idx}`}
                        onClick={() => pickSlot(activeOrder, slot)}
                        className="rounded-xl border border-slate-200 p-3 text-left hover:border-indigo-400 hover:bg-indigo-50/40 transition"
                      >
                        <div className="text-sm font-bold text-slate-900">
                          {new Date(slot.startUtc).toLocaleString("vi-VN", { timeZone: browserTz })}
                        </div>
                        <div className="mt-1 text-xs text-slate-600">
                          {slot.zoomLabel ?? "One Zoom"}
                          {slot.totalScore !== undefined && (
                            <span className="ml-2 rounded bg-indigo-50 px-1.5 py-0.5 text-[11px] font-semibold text-indigo-700">
                              Zero-Gap Score: {slot.totalScore}
                            </span>
                          )}
                        </div>
                        {slot.assignments && slot.assignments.length > 0 && (
                          <div className="mt-1 text-[11px] text-slate-500">
                            Mentor: {slot.assignments.map((a) => a.staffName).join(" → ")}
                          </div>
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Mobile Bottom Drawer Giỏ lịch trọn gói (SRS v1.1 Mục 3: Responsive Mobile) */}
      {enrollment && !enrollment.isInitialBooked && (
        <div className="lg:hidden fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white shadow-2xl">
          <button
            onClick={() => setMobileCartOpen((v) => !v)}
            className="flex w-full items-center justify-between px-4 py-3 text-left"
          >
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <ShoppingBag className="h-4 w-4 text-indigo-600" />
              <span>
                Giỏ lịch: Đã chọn {selectedCount}/{totalSessions} buổi
              </span>
            </div>
            {mobileCartOpen ? <ChevronDown className="h-5 w-5" /> : <ChevronUp className="h-5 w-5" />}
          </button>

          {mobileCartOpen && (
            <div className="max-h-72 overflow-y-auto border-t border-slate-100 px-4 py-3 space-y-2">
              {enrollment.bookedSessions.map((s) => {
                const picked = cart[s.sequenceOrder];
                return (
                  <button
                    key={s.id}
                    onClick={() => {
                      scanSlots(s.sequenceOrder);
                      setMobileCartOpen(false);
                    }}
                    className="w-full rounded-xl border border-slate-200 p-2.5 text-left text-xs"
                  >
                    <div className="font-bold text-slate-900">
                      Buổi {s.sequenceOrder}: {s.title}
                    </div>
                    <div className={picked ? "text-indigo-700 font-semibold" : "text-amber-600"}>
                      {picked
                        ? new Date(picked.startUtc).toLocaleString("vi-VN", { timeZone: browserTz })
                        : "Chạm để chọn khung giờ"}
                    </div>
                  </button>
                );
              })}
              <button
                disabled={!canConfirmAll}
                onClick={confirmFullBatch}
                className={`w-full rounded-xl py-3 text-sm font-bold text-white ${
                  canConfirmAll ? "bg-indigo-600" : "bg-slate-300"
                }`}
              >
                Xác nhận toàn bộ lịch ({selectedCount}/{totalSessions})
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
