export interface TimeRange {
  startUtc: Date;
  endUtc: Date;
}

export interface ScheduledShift extends TimeRange {
  bufferMinutes?: number;
  taskId?: string;
}

export interface TaskDefinition {
  id: string;
  name: string;
  durationMinutes: number;
  bufferMinutes: number;
}

export interface WeeklyWorkingWindow {
  start: string; // "HH:mm" in staff timezone (default GMT+7)
  end: string;   // "HH:mm"
}

export interface MandatoryRestBlock {
  dayOfWeek: number; // 0 (Sun) .. 6 (Sat)
  start: string;     // "HH:mm"
  end: string;       // "HH:mm"
  reason?: string;
}

export interface StaffExternalEventInput extends TimeRange {
  id: string;
  title: string;
  sourceModule: string;
  blocksBooking: boolean;
  countsTowardHealthRule: boolean;
}

export interface StaffCandidateInput {
  staffId: string;
  fullName: string;
  timezone: string;
  capableTaskIds: string[];
  weeklyWorkingHours: Record<string, WeeklyWorkingWindow[]>;
  mandatoryRestBlocks: MandatoryRestBlock[];
  externalBusyBlocks: TimeRange[];
  otherScheduleEvents?: StaffExternalEventInput[];
  existingShifts: ScheduledShift[];
  weeklyScheduledMinutes: number;
}

export interface ZoomRoomInput {
  id: string;
  label: string;
  meetingUrl: string;
  meetingId: string;
  passcode: string;
  capacityTier: number;
  status: "ACTIVE" | "ON_LEAVE" | "INACTIVE" | "ARCHIVED";
  bookedRanges: TimeRange[];
}

export interface ScoredStaffResult {
  staffId: string;
  fullName: string;
  score: number;
  breakdown: {
    adjacent: number;
    microGap: number;
    loadBalance: number;
  };
}

export interface TaskAssignmentSlot {
  taskId: string;
  staffId: string;
  staffName: string;
  startUtc: Date;
  endUtc: Date;
  score: number;
}

export interface AvailableSlotOption {
  startUtc: Date;
  endUtc: Date;
  totalScore: number;
  zoomId: string;
  zoomLabel: string;
  assignments: TaskAssignmentSlot[];
}
