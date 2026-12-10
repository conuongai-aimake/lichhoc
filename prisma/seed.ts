import { PrismaClient, UserRole, ProgramTier, DurationPreset, SessionMode, ExecutionType, MasterEventType } from "@prisma/client";
import { encryptSecret } from "../src/lib/crypto";

const prisma = new PrismaClient();

async function main() {
  console.log("Seeding Hybrid Coaching & Training Orchestrator...");

  // 1. System Settings
  await prisma.systemSetting.upsert({
    where: { key: "MAX_CONCURRENT_ZOOM" },
    update: { value: "5" },
    create: { key: "MAX_CONCURRENT_ZOOM", value: "5" },
  });
  await prisma.systemSetting.upsert({
    where: { key: "RESCHEDULE_FEE_VND" },
    update: { value: "200000" },
    create: { key: "RESCHEDULE_FEE_VND", value: "200000" },
  });

  // 2. Users (Admin, Operator, 3 Trainers, 2 Students)
  const admin = await prisma.user.upsert({
    where: { email: "admin@coaching.vn" },
    update: {},
    create: {
      email: "admin@coaching.vn",
      fullName: "Nguyễn Minh Quản Trị",
      role: UserRole.ADMIN,
      timezone: "Asia/Ho_Chi_Minh",
    },
  });

  const operator = await prisma.user.upsert({
    where: { email: "cskh@coaching.vn" },
    update: {},
    create: {
      email: "cskh@coaching.vn",
      fullName: "Trần Thu Hà (CSKH)",
      role: UserRole.OPERATOR,
      timezone: "Asia/Ho_Chi_Minh",
    },
  });

  const trainer1 = await prisma.user.upsert({
    where: { email: "mentor.an@coaching.vn" },
    update: {},
    create: {
      email: "mentor.an@coaching.vn",
      fullName: "Lê Hoàng An (Senior Coach)",
      role: UserRole.STAFF,
      timezone: "Asia/Ho_Chi_Minh",
    },
  });

  const trainer2 = await prisma.user.upsert({
    where: { email: "mentor.linh@coaching.vn" },
    update: {},
    create: {
      email: "mentor.linh@coaching.vn",
      fullName: "Phạm Thùy Linh (Technical Mentor)",
      role: UserRole.STAFF,
      timezone: "Asia/Ho_Chi_Minh",
    },
  });

  const student1 = await prisma.user.upsert({
    where: { email: "hocvien.nam@gmail.com" },
    update: {},
    create: {
      email: "hocvien.nam@gmail.com",
      fullName: "Đỗ Hải Nam",
      role: UserRole.STUDENT,
      timezone: "Asia/Ho_Chi_Minh",
    },
  });

  // 3. Task Library (FR-01)
  const taskDiagnostic = await prisma.taskLibrary.upsert({
    where: { id: "task_diagnostic" },
    update: {},
    create: {
      id: "task_diagnostic",
      name: "Đánh giá đầu vào & Thiết lập mục tiêu",
      description: "Phân tích hiện trạng và xây lộ trình đồng hành cá nhân hóa",
      durationMinutes: 60,
      bufferMinutes: 15,
      requiredSkillTags: ["coaching", "onboarding"],
    },
  });

  const taskTechSetup = await prisma.taskLibrary.upsert({
    where: { id: "task_tech_setup" },
    update: {},
    create: {
      id: "task_tech_setup",
      name: "Cấu hình hệ thống & Thực hành trực tiếp",
      description: "Cầm tay chỉ việc triển khai công cụ",
      durationMinutes: 45,
      bufferMinutes: 15,
      requiredSkillTags: ["technical", "implementation"],
    },
  });

  const taskReview = await prisma.taskLibrary.upsert({
    where: { id: "task_review" },
    update: {},
    create: {
      id: "task_review",
      name: "Review tiến độ & Tối ưu KPI",
      description: "Đo lường kết quả và hiệu chỉnh kế hoạch tuần kế tiếp",
      durationMinutes: 60,
      bufferMinutes: 10,
      requiredSkillTags: ["coaching", "review"],
    },
  });

  // 4. Staff Profiles (FR-02: Working hours & Mandatory Rest Blocks)
  const defaultWorkingHours = {
    "1": [{ start: "08:30", end: "21:00" }],
    "2": [{ start: "08:30", end: "21:00" }],
    "3": [{ start: "08:30", end: "21:00" }],
    "4": [{ start: "08:30", end: "21:00" }],
    "5": [{ start: "08:30", end: "21:00" }],
    "6": [{ start: "09:00", end: "17:00" }],
  };

  await prisma.staffProfile.upsert({
    where: { userId: trainer1.id },
    update: {},
    create: {
      userId: trainer1.id,
      capableTaskIds: [taskDiagnostic.id, taskReview.id, taskTechSetup.id],
      weeklyWorkingHours: defaultWorkingHours,
      mandatoryRestBlocks: [
        { dayOfWeek: 1, start: "12:00", end: "13:30", reason: "Nghỉ trưa bắt buộc" },
        { dayOfWeek: 2, start: "12:00", end: "13:30", reason: "Nghỉ trưa bắt buộc" },
        { dayOfWeek: 3, start: "12:00", end: "13:30", reason: "Nghỉ trưa bắt buộc" },
        { dayOfWeek: 3, start: "18:00", end: "22:00", reason: "Nghỉ tối thứ 4" },
        { dayOfWeek: 4, start: "12:00", end: "13:30", reason: "Nghỉ trưa bắt buộc" },
        { dayOfWeek: 5, start: "12:00", end: "13:30", reason: "Nghỉ trưa bắt buộc" },
      ],
      calendarSyncChannelId: "gcal-channel-trainer-an",
    },
  });

  await prisma.staffProfile.upsert({
    where: { userId: trainer2.id },
    update: {},
    create: {
      userId: trainer2.id,
      capableTaskIds: [taskTechSetup.id, taskReview.id],
      weeklyWorkingHours: defaultWorkingHours,
      mandatoryRestBlocks: [
        { dayOfWeek: 1, start: "12:00", end: "13:30", reason: "Nghỉ trưa" },
        { dayOfWeek: 2, start: "12:00", end: "13:30", reason: "Nghỉ trưa" },
        { dayOfWeek: 3, start: "12:00", end: "13:30", reason: "Nghỉ trưa" },
        { dayOfWeek: 4, start: "12:00", end: "13:30", reason: "Nghỉ trưa" },
        { dayOfWeek: 5, start: "12:00", end: "13:30", reason: "Nghỉ trưa" },
      ],
      calendarSyncChannelId: "gcal-channel-trainer-linh",
    },
  });

  // 5. One Zoom Pool (FR-03: Static Links with encrypted Host Key)
  const zoom100A = await prisma.zoomPool.upsert({
    where: { id: "zoom_100_a" },
    update: {},
    create: {
      id: "zoom_100_a",
      label: "One Zoom Room 01 (1:1 / Small Group)",
      meetingUrl: "https://zoom.us/j/8110001111",
      meetingId: "811 000 1111",
      passcode: "202601",
      hostKeyEncrypted: encryptSecret("482910"),
      capacityTier: 100,
    },
  });

  await prisma.zoomPool.upsert({
    where: { id: "zoom_100_b" },
    update: {},
    create: {
      id: "zoom_100_b",
      label: "One Zoom Room 02 (1:1 / Small Group)",
      meetingUrl: "https://zoom.us/j/8110002222",
      meetingId: "811 000 2222",
      passcode: "202602",
      hostKeyEncrypted: encryptSecret("739204"),
      capacityTier: 100,
    },
  });

  const zoom300 = await prisma.zoomPool.upsert({
    where: { id: "zoom_300_a" },
    update: {},
    create: {
      id: "zoom_300_a",
      label: "One Zoom Hall 300 (Group & Cohort)",
      meetingUrl: "https://zoom.us/j/8330003333",
      meetingId: "833 000 3333",
      passcode: "300888",
      hostKeyEncrypted: encryptSecret("915623"),
      capacityTier: 300,
    },
  });

  // 6. Program Template (FR-04: PRO 8W with 4 sequential sessions)
  const proTemplate = await prisma.programTemplate.upsert({
    where: { id: "tpl_pro_8w" },
    update: {},
    create: {
      id: "tpl_pro_8w",
      name: "Gói Đồng Hành PRO (8 Tuần)",
      tier: ProgramTier.PRO,
      durationPreset: DurationPreset.W8,
      maxSessionsPerWeek: 2,
      minHoursBetweenSessions: 24,
      freeRescheduleLimit: 2,
      autoCohortTiers: ["COMMUNITY", "PRO"],
      templateSessions: {
        create: [
          {
            sequenceOrder: 1,
            title: "Buổi 1: Đánh giá đầu vào & Thiết lập mục tiêu (1:1)",
            sessionMode: SessionMode.ONE_ON_ONE,
            taskIds: [taskDiagnostic.id],
            executionType: ExecutionType.SEQUENTIAL,
          },
          {
            sequenceOrder: 2,
            title: "Buổi 2: Thực hành cấu hình hệ thống (1:1 ghép 2 việc)",
            sessionMode: SessionMode.ONE_ON_ONE,
            taskIds: [taskTechSetup.id, taskReview.id],
            executionType: ExecutionType.SEQUENTIAL,
          },
          {
            sequenceOrder: 3,
            title: "Buổi 3: Group Coaching Hỏi Đáp Tuần",
            sessionMode: SessionMode.GROUP_RECURRING,
            taskIds: [taskReview.id],
            executionType: ExecutionType.SEQUENTIAL,
          },
          {
            sequenceOrder: 4,
            title: "Buổi 4: Tổng kết & Tối ưu KPI (1:1)",
            sessionMode: SessionMode.ONE_ON_ONE,
            taskIds: [taskReview.id],
            executionType: ExecutionType.SEQUENTIAL,
          },
        ],
      },
    },
  });

  // 7. Master Events (Group Recurring & Cohort Events)
  const now = new Date();
  const nextWeekWed = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  nextWeekWed.setUTCHours(12, 0, 0, 0); // 19:00 GMT+7
  const nextWeekWedEnd = new Date(nextWeekWed.getTime() + 90 * 60 * 1000);

  await prisma.masterEvent.upsert({
    where: { id: "evt_group_weekly_1" },
    update: {},
    create: {
      id: "evt_group_weekly_1",
      title: "Group Coaching Tuần — Giải đáp thực chiến",
      eventType: MasterEventType.GROUP_RECURRING,
      allowedTiers: ["PRO", "ELITE"],
      startTimeUtc: nextWeekWed,
      endTimeUtc: nextWeekWedEnd,
      trainerIds: [trainer1.id],
      zoomId: zoom300.id,
      maxCapacity: 25,
    },
  });

  const cohortDate = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000);
  cohortDate.setUTCHours(13, 0, 0, 0); // 20:00 GMT+7
  const cohortEnd = new Date(cohortDate.getTime() + 120 * 60 * 1000);

  await prisma.masterEvent.upsert({
    where: { id: "evt_cohort_pro_1" },
    update: {},
    create: {
      id: "evt_cohort_pro_1",
      title: "Workshop Định Kỳ PRO — Hệ thống hóa Quy trình",
      eventType: MasterEventType.COHORT_EVENT,
      allowedTiers: ["PRO", "ELITE"],
      startTimeUtc: cohortDate,
      endTimeUtc: cohortEnd,
      trainerIds: [trainer1.id, trainer2.id],
      zoomId: zoom300.id,
      maxCapacity: 200,
    },
  });

  // 8. Sample Cross-Module Staff Schedule Events (chặn booking & sẵn sàng mở rộng phân hệ khác)
  const opsMeetingStart = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000);
  opsMeetingStart.setUTCHours(2, 0, 0, 0); // 09:00 GMT+7
  const opsMeetingEnd = new Date(opsMeetingStart.getTime() + 90 * 60 * 1000);

  await prisma.staffScheduleEvent.upsert({
    where: { id: "staff_evt_internal_1" },
    update: {},
    create: {
      id: "staff_evt_internal_1",
      staffId: trainer1.id,
      title: "Họp giao ban Vận hành tuần",
      description: "Đồng bộ tiến độ từ phân hệ Operations",
      sourceModule: "OPERATIONS",
      eventType: "MEETING",
      blocksBooking: true,
      countsTowardHealthRule: true,
      startTimeUtc: opsMeetingStart,
      endTimeUtc: opsMeetingEnd,
      externalRefId: "OPS-WEEKLY-01",
      metadata: { department: "Operations", priority: "HIGH" },
      createdById: admin.id,
    },
  });

  console.log("Seed completed:", {
    admin: admin.email,
    operator: operator.email,
    trainers: [trainer1.email, trainer2.email],
    student: student1.email,
    template: proTemplate.name,
    zoomRooms: [zoom100A.label, zoom300.label],
  });
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
