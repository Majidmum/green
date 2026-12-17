import { z } from "zod";
import { normalizeTjPhone } from "../utils/phone.js";

// Номер Таджикистана: 9 цифр после +992 (допускаем ввод с кодом страны и пробелами).
const tjPhone = z
  .string()
  .trim()
  .min(1, "Введите номер телефона")
  .refine((v) => normalizeTjPhone(v) !== null, "Введите номер Таджикистана: 9 цифр, например 92 123 45 67");

// Вход и регистрация по SMS-коду
export const phoneLoginSchema = z.object({ phone: tjPhone });

export const phoneRegisterSchema = z.object({
  full_name: z.string().trim().min(2, "Введите имя").max(100, "Слишком длинное имя"),
  phone: tjPhone,
});

export const otpCodeSchema = z.object({
  code: z.string().trim().regex(/^\d{6,10}$/, "Введите код из SMS"),
});

// Вход по почте и паролю (сотрудники и клиенты, зарегистрированные по почте)
export const loginSchema = z.object({
  email: z.string().trim().email("Введите корректный email"),
  password: z.string().min(1, "Введите пароль"),
});

export const resetSchema = z.object({
  email: z.string().trim().email("Введите корректный email"),
});

export const newPasswordSchema = z
  .object({
    password: z.string().min(8, "Минимум 8 символов"),
    confirm: z.string(),
  })
  .refine((v) => v.password === v.confirm, {
    path: ["confirm"],
    message: "Пароли не совпадают",
  });
