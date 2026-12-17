import { NextResponse } from "next/server";
import { handleSendSmsHook } from "@/lib/sms/hook";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Сюда обращается Supabase Auth («Authentication → Hooks → Send SMS hook»), когда клиенту нужно отправить код.
// Доступ защищён подписью запроса (SEND_SMS_HOOK_SECRET), без неё эндпоинт отвечает 401.
export async function POST(request) {
  const payload = await request.text();
  const { status, body } = await handleSendSmsHook({ payload, headers: request.headers });
  return NextResponse.json(body, { status });
}
