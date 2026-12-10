import { NextResponse, type NextRequest } from "next/server";
import { loadEnv } from "@/config/env";
import { apiErrorResponse } from "@/lib/api-error";
import { runReminderSweep } from "@/lib/reminders";
import { SESSION_COOKIE_NAME, userHasAnyRole, verifySessionToken } from "@/lib/session";

function constantTimeEquals(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function isAuthorizedCronRequest(req: NextRequest): Promise<boolean> {
  const env = loadEnv();

  // 1. Xác thực qua CRON_SECRET (cho Cloudflare Cron / GitHub Actions / n8n / UptimeRobot)
  if (env.CRON_SECRET && env.CRON_SECRET.length >= 16) {
    const authHeader = req.headers.get("authorization") ?? "";
    const bearer = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    const headerSecret = req.headers.get("x-cron-secret")?.trim() ?? "";
    const provided = bearer || headerSecret;
    if (provided && constantTimeEquals(provided, env.CRON_SECRET)) {
      return true;
    }
  }

  // 2. Xác thực qua phiên đăng nhập ADMIN / OPERATOR (cho nút chạy thủ công trên giao diện)
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  const user = await verifySessionToken(token);
  if (user && userHasAnyRole(user, ["ADMIN", "OPERATOR"])) {
    return true;
  }

  return false;
}

async function handleCron(req: NextRequest) {
  try {
    const authorized = await isAuthorizedCronRequest(req);
    if (!authorized) {
      return NextResponse.json(
        {
          code: "UNAUTHORIZED",
          error: "Cần CRON_SECRET hợp lệ hoặc phiên đăng nhập ADMIN/OPERATOR để chạy tác vụ nhắc lịch.",
        },
        { status: 401 }
      );
    }

    const summary = await runReminderSweep(new Date());
    return NextResponse.json({ ok: true, summary });
  } catch (error) {
    return apiErrorResponse("CRON_REMINDERS_FAILED", "Không thể chạy tác vụ quét & gửi nhắc lịch.", 500, error);
  }
}

export async function POST(req: NextRequest) {
  return handleCron(req);
}

export async function GET(req: NextRequest) {
  return handleCron(req);
}
