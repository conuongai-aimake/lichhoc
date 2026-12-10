import { describe, expect, it } from "vitest";
import {
  evaluateHealthRule,
  scoreStaffSlot,
  allocateZoomRoom,
  validateUpfrontBatchBooking,
  evaluateDominoReschedule,
  scanOneOnOneAvailability,
  evaluateOvertimeImpact,
} from "../index";

const d = (iso: string) => new Date(iso);

describe("SRS 4.1 - Health Rule (5h / 1.5h Work Streaks)", () => {
  it("allows a continuous streak up to exactly 300 minutes (5 hours)", () => {
    const existing = [
      { startUtc: d("2026-12-15T01:00:00Z"), endUtc: d("2026-12-15T03:00:00Z") }, // 120m
      { startUtc: d("2026-12-15T03:30:00Z"), endUtc: d("2026-12-15T05:30:00Z") }, // 120m (gap 30m < 90m)
    ];
    const candidate = {
      startUtc: d("2026-12-15T06:00:00Z"),
      endUtc: d("2026-12-15T07:00:00Z"), // 60m -> total 300m
    };

    const res = evaluateHealthRule(existing, candidate);
    expect(res.valid).toBe(true);
    expect(res.maxStreakMinutes).toBe(300);
  });

  it("rejects a continuous streak exceeding 300 minutes when gaps are < 90 minutes", () => {
    const existing = [
      { startUtc: d("2026-12-15T01:00:00Z"), endUtc: d("2026-12-15T03:00:00Z") }, // 120m
      { startUtc: d("2026-12-15T03:30:00Z"), endUtc: d("2026-12-15T05:30:00Z") }, // 120m
    ];
    const candidate = {
      startUtc: d("2026-12-15T06:00:00Z"),
      endUtc: d("2026-12-15T07:01:00Z"), // 61m -> total 301m
    };

    const res = evaluateHealthRule(existing, candidate);
    expect(res.valid).toBe(false);
    expect(res.maxStreakMinutes).toBe(301);
  });

  it("resets the streak when there is a break of >= 90 minutes", () => {
    const existing = [
      { startUtc: d("2026-12-15T01:00:00Z"), endUtc: d("2026-12-15T05:00:00Z") }, // 240m
    ];
    const candidate = {
      startUtc: d("2026-12-15T06:30:00Z"), // exactly 90m break!
      endUtc: d("2026-12-15T08:30:00Z"),   // 120m -> new streak
    };

    const res = evaluateHealthRule(existing, candidate);
    expect(res.valid).toBe(true);
    expect(res.streaks.length).toBe(2);
    expect(res.maxStreakMinutes).toBe(240);
  });
});

describe("SRS 4.2 - Zero-Gap Slot Scoring", () => {
  it("awards +100 adjacent bonus when starting right after previous shift + buffer", () => {
    const res = scoreStaffSlot({
      staffId: "s1",
      fullName: "Coach A",
      existingDayShifts: [
        {
          startUtc: d("2026-12-15T02:00:00Z"),
          endUtc: d("2026-12-15T03:00:00Z"),
          bufferMinutes: 15,
        },
      ],
      candidateShift: {
        startUtc: d("2026-12-15T03:15:00Z"),
        endUtc: d("2026-12-15T04:15:00Z"),
      },
      candidateBufferMinutes: 15,
      shortestTaskMinutes: 45,
      weeklyScheduledMinutes: 600,
    });

    expect(res.breakdown.adjacent).toBe(100);
    expect(res.breakdown.microGap).toBe(0);
    expect(res.score).toBeGreaterThan(100);
  });

  it("penalizes -80 when creating an unusable micro-gap smaller than shortest task", () => {
    const res = scoreStaffSlot({
      staffId: "s1",
      fullName: "Coach A",
      existingDayShifts: [
        {
          startUtc: d("2026-12-15T02:00:00Z"),
          endUtc: d("2026-12-15T03:00:00Z"),
          bufferMinutes: 10,
        },
      ],
      candidateShift: {
        // 35m after end -> 25m effective gap (< 45m shortest task)
        startUtc: d("2026-12-15T03:35:00Z"),
        endUtc: d("2026-12-15T04:35:00Z"),
      },
      candidateBufferMinutes: 10,
      shortestTaskMinutes: 45,
      weeklyScheduledMinutes: 0,
    });

    expect(res.breakdown.adjacent).toBe(0);
    expect(res.breakdown.microGap).toBe(-80);
    expect(res.score).toBe(-50); // -80 + 30 load balance
  });
});

describe("SRS 4.3 - One Zoom Bin-Packing Allocator", () => {
  it("blocks slot when MAX_CONCURRENT_ZOOM is reached", () => {
    const res = allocateZoomRoom({
      slot: { startUtc: d("2026-12-15T02:00:00Z"), endUtc: d("2026-12-15T03:00:00Z") },
      requiredCapacity: 100,
      maxConcurrentZoom: 2,
      zoomPool: [
        {
          id: "z1",
          label: "Room 1",
          meetingUrl: "https://zoom.us/j/1",
          meetingId: "1",
          passcode: "1",
          capacityTier: 100,
          status: "ACTIVE",
          bookedRanges: [],
        },
      ],
      allActiveZoomEvents: [
        { startUtc: d("2026-12-15T01:30:00Z"), endUtc: d("2026-12-15T02:30:00Z") },
        { startUtc: d("2026-12-15T02:00:00Z"), endUtc: d("2026-12-15T03:00:00Z") },
      ],
    });

    expect(res.allocated).toBe(false);
    expect(res.concurrentCount).toBe(2);
  });

  it("enforces ±10m padding and prefers bin-packed recently ended room over unused room", () => {
    const res = allocateZoomRoom({
      slot: { startUtc: d("2026-12-15T03:30:00Z"), endUtc: d("2026-12-15T04:30:00Z") },
      requiredCapacity: 100,
      maxConcurrentZoom: 5,
      zoomPool: [
        {
          id: "z_unused",
          label: "Unused Room",
          meetingUrl: "https://zoom.us/j/1",
          meetingId: "1",
          passcode: "1",
          capacityTier: 100,
          status: "ACTIVE",
          bookedRanges: [],
        },
        {
          id: "z_too_close",
          label: "Too Close Room",
          meetingUrl: "https://zoom.us/j/2",
          meetingId: "2",
          passcode: "2",
          capacityTier: 100,
          status: "ACTIVE",
          // Ends at 03:25 -> violates 10m padding for 03:30 start!
          bookedRanges: [
            { startUtc: d("2026-12-15T02:25:00Z"), endUtc: d("2026-12-15T03:25:00Z") },
          ],
        },
        {
          id: "z_binpack",
          label: "Bin-Pack Room",
          meetingUrl: "https://zoom.us/j/3",
          meetingId: "3",
          passcode: "3",
          capacityTier: 100,
          status: "ACTIVE",
          // Ends at 03:20 -> valid with 10m padding, and has prior session!
          bookedRanges: [
            { startUtc: d("2026-12-15T02:00:00Z"), endUtc: d("2026-12-15T03:20:00Z") },
          ],
        },
      ],
      allActiveZoomEvents: [],
    });

    expect(res.allocated).toBe(true);
    expect(res.zoomRoom?.id).toBe("z_binpack");
  });
});

describe("SRS FR-07 - Upfront Batch Booking Validator", () => {
  it("validates full N sequential sessions within End_Date and weekly cap", () => {
    const res = validateUpfrontBatchBooking(
      [
        { sequenceOrder: 1, startUtc: d("2026-12-15T02:00:00Z"), endUtc: d("2026-12-15T03:00:00Z") },
        { sequenceOrder: 2, startUtc: d("2026-12-17T02:00:00Z"), endUtc: d("2026-12-17T03:00:00Z") },
      ],
      {
        expectedTotalSessions: 2,
        startDateUtc: d("2026-12-14T00:00:00Z"),
        endDateUtc: d("2027-01-14T23:59:59Z"),
        maxSessionsPerWeek: 2,
        minHoursBetweenSessions: 24,
      }
    );

    expect(res.valid).toBe(true);
    expect(res.errors).toHaveLength(0);
  });

  it("rejects incomplete selection, weekly cap overflow, and End_Date overflow", () => {
    const res = validateUpfrontBatchBooking(
      [
        { sequenceOrder: 1, startUtc: d("2026-12-15T02:00:00Z"), endUtc: d("2026-12-15T03:00:00Z") },
        { sequenceOrder: 2, startUtc: d("2026-12-16T04:00:00Z"), endUtc: d("2026-12-16T05:00:00Z") },
        { sequenceOrder: 3, startUtc: d("2026-12-18T04:00:00Z"), endUtc: d("2026-12-18T05:00:00Z") },
      ],
      {
        expectedTotalSessions: 4,
        startDateUtc: d("2026-12-14T00:00:00Z"),
        endDateUtc: d("2026-12-17T23:59:59Z"),
        maxSessionsPerWeek: 2,
        minHoursBetweenSessions: 24,
      }
    );

    expect(res.valid).toBe(false);
    expect(res.errors.length).toBeGreaterThanOrEqual(3);
  });
});

describe("SRS FR-08, FR-09, FR-10 - Domino Reschedule Engine", () => {
  const baseSessions = [
    { id: "s1", sequenceOrder: 1, startUtc: d("2026-12-20T02:00:00Z"), endUtc: d("2026-12-20T03:00:00Z") },
    { id: "s2", sequenceOrder: 2, startUtc: d("2026-12-23T02:00:00Z"), endUtc: d("2026-12-23T03:00:00Z") },
    { id: "s3", sequenceOrder: 3, startUtc: d("2026-12-27T02:00:00Z"), endUtc: d("2026-12-27T03:00:00Z") },
  ];

  it("blocks reschedule within 24 hours of session start", () => {
    const res = evaluateDominoReschedule({
      nowUtc: d("2026-12-19T05:00:00Z"), // only 21h before s1
      allSessions: baseSessions,
      targetSessionId: "s1",
      proposedStartUtc: d("2026-12-21T02:00:00Z"),
      proposedEndUtc: d("2026-12-21T03:00:00Z"),
      startDateUtc: d("2026-12-14T00:00:00Z"),
      endDateUtc: d("2027-01-30T23:59:59Z"),
      maxSessionsPerWeek: 2,
      minHoursBetweenSessions: 24,
      rescheduleUsedCount: 0,
      freeRescheduleLimit: 2,
      paidRescheduleApproved: false,
      defaultFeeVnd: 200000,
    });

    expect(res.allowed).toBe(false);
    expect(res.errors[0]).toContain("24 giờ");
  });

  it("triggers Domino reschedule when moving session 1 past session 2", () => {
    const res = evaluateDominoReschedule({
      nowUtc: d("2026-12-15T00:00:00Z"),
      allSessions: baseSessions,
      targetSessionId: "s1",
      proposedStartUtc: d("2026-12-24T02:00:00Z"), // after s2 (Dec 23)
      proposedEndUtc: d("2026-12-24T03:00:00Z"),
      startDateUtc: d("2026-12-14T00:00:00Z"),
      endDateUtc: d("2027-01-30T23:59:59Z"),
      maxSessionsPerWeek: 2,
      minHoursBetweenSessions: 24,
      rescheduleUsedCount: 1,
      freeRescheduleLimit: 2,
      paidRescheduleApproved: false,
      defaultFeeVnd: 200000,
    });

    expect(res.requiresDominoReschedule).toBe(true);
    expect(res.affectedSequenceOrders).toEqual([1, 2, 3]);
    expect(res.allowed).toBe(false); // because subsequentProposedSlots not supplied yet
  });

  it("succeeds Domino reschedule when all subsequent sessions are validly re-selected", () => {
    const res = evaluateDominoReschedule({
      nowUtc: d("2026-12-15T00:00:00Z"),
      allSessions: baseSessions,
      targetSessionId: "s1",
      proposedStartUtc: d("2026-12-24T02:00:00Z"),
      proposedEndUtc: d("2026-12-24T03:00:00Z"),
      subsequentProposedSlots: [
        { sequenceOrder: 2, startUtc: d("2026-12-26T02:00:00Z"), endUtc: d("2026-12-26T03:00:00Z") },
        { sequenceOrder: 3, startUtc: d("2026-12-30T02:00:00Z"), endUtc: d("2026-12-30T03:00:00Z") },
      ],
      startDateUtc: d("2026-12-14T00:00:00Z"),
      endDateUtc: d("2027-01-30T23:59:59Z"),
      maxSessionsPerWeek: 2,
      minHoursBetweenSessions: 24,
      rescheduleUsedCount: 1,
      freeRescheduleLimit: 2,
      paidRescheduleApproved: false,
      defaultFeeVnd: 200000,
    });

    expect(res.requiresDominoReschedule).toBe(true);
    expect(res.allowed).toBe(true);
    expect(res.isPaidReschedule).toBe(false);
  });

  it("requires fee payment on 3rd reschedule unless operator approved", () => {
    const res = evaluateDominoReschedule({
      nowUtc: d("2026-12-15T00:00:00Z"),
      allSessions: baseSessions,
      targetSessionId: "s1",
      proposedStartUtc: d("2026-12-21T02:00:00Z"),
      proposedEndUtc: d("2026-12-21T03:00:00Z"),
      startDateUtc: d("2026-12-14T00:00:00Z"),
      endDateUtc: d("2027-01-30T23:59:59Z"),
      maxSessionsPerWeek: 2,
      minHoursBetweenSessions: 24,
      rescheduleUsedCount: 2,
      freeRescheduleLimit: 2,
      paidRescheduleApproved: false,
      defaultFeeVnd: 200000,
    });

    expect(res.allowed).toBe(false);
    expect(res.isPaidReschedule).toBe(true);
    expect(res.requiresFeePayment).toBe(true);
    expect(res.feeAmount).toBe(200000);
  });
});

describe("Integrated Availability Matrix Scanner", () => {
  it("finds slots respecting working hours, mandatory rest blocks, health rule, and Zoom pool", () => {
    // Tuesday 2026-12-15 in GMT+7: 08:30-17:00 GMT+7 = 01:30-10:00 UTC
    const slots = scanOneOnOneAvailability({
      windowStartUtc: d("2026-12-15T02:00:00Z"), // 09:00 GMT+7
      windowEndUtc: d("2026-12-15T08:00:00Z"),   // 15:00 GMT+7
      stepMinutes: 30,
      tasks: [{ id: "t1", name: "Coaching", durationMinutes: 60, bufferMinutes: 15 }],
      executionType: "SEQUENTIAL",
      shortestTaskMinutesInLibrary: 45,
      staffCandidates: [
        {
          staffId: "st1",
          fullName: "Coach An",
          timezone: "Asia/Ho_Chi_Minh",
          capableTaskIds: ["t1"],
          weeklyWorkingHours: { "2": [{ start: "08:30", end: "18:00" }] },
          mandatoryRestBlocks: [{ dayOfWeek: 2, start: "12:00", end: "13:30" }], // 05:00-06:30 UTC
          externalBusyBlocks: [],
          existingShifts: [],
          weeklyScheduledMinutes: 120,
        },
      ],
      zoomPool: [
        {
          id: "z1",
          label: "Room 01",
          meetingUrl: "https://zoom.us/j/1",
          meetingId: "1",
          passcode: "1",
          capacityTier: 100,
          status: "ACTIVE",
          bookedRanges: [],
        },
      ],
      allActiveZoomEvents: [],
      maxConcurrentZoom: 5,
    });

    expect(slots.length).toBeGreaterThan(0);
    // Ensure NO returned slot overlaps mandatory lunch break 05:00-06:30 UTC (12:00-13:30 GMT+7)
    for (const s of slots) {
      const overlapsLunch =
        s.startUtc.getTime() < d("2026-12-15T06:30:00Z").getTime() &&
        d("2026-12-15T05:00:00Z").getTime() < s.endUtc.getTime();
      expect(overlapsLunch).toBe(false);
    }
  });

  it("blocks booking slots overlapping cross-module staff events and enforces 5h/1.5h on work events", () => {
    // Staff already has a 4.5-hour (270m) Sales/Ops event 02:00-06:30 UTC that counts toward 5h rule
    const slots = scanOneOnOneAvailability({
      windowStartUtc: d("2026-12-15T02:00:00Z"), // 09:00 GMT+7
      windowEndUtc: d("2026-12-15T10:00:00Z"),   // 17:00 GMT+7
      stepMinutes: 30,
      tasks: [{ id: "t1", name: "Coaching", durationMinutes: 60, bufferMinutes: 15 }],
      executionType: "SEQUENTIAL",
      shortestTaskMinutesInLibrary: 45,
      staffCandidates: [
        {
          staffId: "st1",
          fullName: "Coach An",
          timezone: "Asia/Ho_Chi_Minh",
          capableTaskIds: ["t1"],
          weeklyWorkingHours: { "2": [{ start: "08:30", end: "18:00" }] },
          mandatoryRestBlocks: [],
          externalBusyBlocks: [],
          otherScheduleEvents: [
            {
              id: "evt_ops_1",
              title: "Họp vận hành & Tư vấn Sales",
              sourceModule: "SALES_CONSULTATION",
              startUtc: d("2026-12-15T02:00:00Z"),
              endUtc: d("2026-12-15T06:30:00Z"), // 270m work streak
              blocksBooking: true,
              countsTowardHealthRule: true,
            },
          ],
          existingShifts: [],
          weeklyScheduledMinutes: 270,
        },
      ],
      zoomPool: [
        {
          id: "z1",
          label: "Room 01",
          meetingUrl: "https://zoom.us/j/1",
          meetingId: "1",
          passcode: "1",
          capacityTier: 100,
          status: "ACTIVE",
          bookedRanges: [],
        },
      ],
      allActiveZoomEvents: [],
      maxConcurrentZoom: 5,
    });

    // No slot before 08:00 UTC (06:30 + 90m break reset) should be allowed because 270m + 60m = 330m > 300m!
    expect(slots.length).toBeGreaterThan(0);
    for (const s of slots) {
      expect(s.startUtc.getTime()).toBeGreaterThanOrEqual(d("2026-12-15T08:00:00Z").getTime());
    }
  });
});

describe("SRS v1.1 - Overtime & Overlap Alert Engine", () => {
  it("calculates overtime minutes and triggers Overlap Alert when bleeding into next session", () => {
    const res = evaluateOvertimeImpact({
      plannedStartUtc: d("2026-12-15T13:00:00Z"), // 20:00 GMT+7
      plannedEndUtc: d("2026-12-15T14:00:00Z"),   // 21:00 GMT+7 (60m)
      actualEndUtc: d("2026-12-15T14:30:00Z"),    // 21:30 GMT+7 (90m -> +30m overtime)
      otherSameDayShifts: [
        { startUtc: d("2026-12-15T14:15:00Z"), endUtc: d("2026-12-15T15:15:00Z") },
      ],
    });

    expect(res.plannedDurationMinutes).toBe(60);
    expect(res.actualDurationMinutes).toBe(90);
    expect(res.overtimeMinutes).toBe(30);
    expect(res.overlapsNextSession).toBe(true);
    expect(res.hasOverlapAlert).toBe(true);
  });

  it("triggers Health Rule Alert when overtime breaks the 90m mandatory rest after 5h streak", () => {
    const res = evaluateOvertimeImpact({
      plannedStartUtc: d("2026-12-15T05:00:00Z"),
      plannedEndUtc: d("2026-12-15T06:00:00Z"),   // 60m
      actualEndUtc: d("2026-12-15T06:20:00Z"),    // +20m overtime -> gap to 07:30 is only 70m (< 90m)!
      otherSameDayShifts: [
        { startUtc: d("2026-12-15T01:00:00Z"), endUtc: d("2026-12-15T05:00:00Z") }, // 240m
        { startUtc: d("2026-12-15T07:30:00Z"), endUtc: d("2026-12-15T08:30:00Z") }, // 60m -> total 380m > 300m
      ],
    });

    expect(res.overtimeMinutes).toBe(20);
    expect(res.overlapsNextSession).toBe(false);
    expect(res.violatesHealthRule).toBe(true);
    expect(res.hasOverlapAlert).toBe(true);
  });

  it("returns zero overtime and no alert when completed on time", () => {
    const res = evaluateOvertimeImpact({
      plannedStartUtc: d("2026-12-15T13:00:00Z"),
      plannedEndUtc: d("2026-12-15T14:00:00Z"),
      actualEndUtc: d("2026-12-15T14:00:00Z"),
      otherSameDayShifts: [
        { startUtc: d("2026-12-15T14:15:00Z"), endUtc: d("2026-12-15T15:15:00Z") },
      ],
    });

    expect(res.overtimeMinutes).toBe(0);
    expect(res.hasOverlapAlert).toBe(false);
  });
});
