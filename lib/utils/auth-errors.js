// Переводит технические ошибки Supabase Auth в понятные сообщения.
export function translateAuthError(error) {
  const code = String(error?.code ?? "").toLowerCase();
  const msg = String(error?.message ?? "").toLowerCase();

  // Вход по SMS-коду
  if (code === "otp_expired" || msg.includes("token has expired") || msg.includes("otp expired")) {
    return "Неверный код или он устарел. Проверьте код или запросите новый";
  }
  if (code === "otp_disabled" || msg.includes("signups not allowed")) {
    return "Аккаунт с таким номером не найден.";
  }
  if (msg.includes("you can only request this after")) return "Код уже отправлен. Подождите минуту и запросите новый";
  if (code === "over_sms_send_rate_limit" || code === "over_request_rate_limit" || msg.includes("rate limit") || msg.includes("too many")) {
    return "Слишком много попыток. Подождите немного и повторите";
  }
  if (code === "sms_send_failed" || msg.includes("error sending") || msg.includes("error running hook") || msg.includes("hook")) {
    return "Не удалось отправить SMS с кодом. Попробуйте позже или войдите через Google или Facebook";
  }
  if (code === "phone_provider_disabled" || code === "sms_provider_disabled" || msg.includes("unsupported phone provider")) {
    return "Вход по SMS пока недоступен. Попробуйте позже";
  }
  if (msg.includes("invalid phone") || msg.includes("e.164")) return "Проверьте номер телефона";

  // Вход по почте и паролю
  if (msg.includes("invalid login credentials")) return "Неверный email или пароль";
  if (msg.includes("email not confirmed")) return "Подтвердите email по ссылке из письма и войдите снова";
  if (msg.includes("user already registered")) return "Этот email уже зарегистрирован";
  if (msg.includes("password should be at least")) return "Пароль слишком короткий (минимум 8 символов)";
  if (msg.includes("banned") || msg.includes("user is banned")) return "Аккаунт заблокирован. Свяжитесь с магазином";
  if (msg.includes("same password")) return "Новый пароль должен отличаться от старого";
  if (msg.includes("fetch") || msg.includes("network")) return "Нет связи с сервером. Проверьте интернет";
  return "Не удалось выполнить действие. Попробуйте ещё раз";
}
