import "server-only";

// Необязательные уведомления в Telegram. Никогда не блокируют и не ломают заказ.
async function call(method, body) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chat = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chat) return;
  try {
    await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: chat, ...body }),
      signal: AbortSignal.timeout(4000),
    });
  } catch {
    // уведомление не критично
  }
}

// text — HTML-разметка (<b>, <i>); sticker — необязательный стикер (TELEGRAM_STICKER_ID), приходит перед текстом
export async function notifyTelegram(text, { sticker = process.env.TELEGRAM_STICKER_ID } = {}) {
  if (sticker) await call("sendSticker", { sticker });
  await call("sendMessage", { text, parse_mode: "HTML", disable_web_page_preview: true });
}
