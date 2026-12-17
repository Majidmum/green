"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowLeft } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { otpCodeSchema, phoneLoginSchema, phoneRegisterSchema } from "@/lib/validations/auth";
import { translateAuthError } from "@/lib/utils/auth-errors";
import { safeNext } from "@/lib/utils/safe-redirect";
import { formatTjPhone, normalizeTjPhone } from "@/lib/utils/phone";
import FormField from "@/components/auth/FormField";

const RESEND_SECONDS = 60;

// Регистрация и вход по номеру телефона. Шаг 1: номер (и имя при регистрации), шаг 2: код из SMS.
// intro и extras (подзаголовок, кнопки Google/Facebook, ссылки) показываются только на шаге ввода номера:
// на шаге с кодом остаётся одно действие.
export default function PhoneAuthForm({ mode = "login", next = "/", intro = null, extras = null }) {
  const router = useRouter();
  const isRegister = mode === "register";
  const [step, setStep] = useState("phone");
  const [phone, setPhone] = useState("");
  const [serverError, setServerError] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const [resending, setResending] = useState(false);

  const phoneForm = useForm({ resolver: zodResolver(isRegister ? phoneRegisterSchema : phoneLoginSchema) });
  const codeForm = useForm({ resolver: zodResolver(otpCodeSchema) });

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  // Просим Supabase отправить код. При регистрации создаём аккаунт, при входе — только для существующих номеров.
  async function requestCode(e164, fullName) {
    const { error } = await createClient().auth.signInWithOtp({
      phone: e164,
      options: {
        channel: "sms",
        shouldCreateUser: isRegister,
        ...(isRegister && fullName ? { data: { full_name: fullName } } : {}),
      },
    });
    return error;
  }

  async function onPhoneSubmit(values) {
    setServerError("");
    const e164 = normalizeTjPhone(values.phone);
    const error = await requestCode(e164, values.full_name?.trim());
    if (error) {
      setServerError(translateAuthError(error));
      return;
    }
    setPhone(e164);
    codeForm.reset({ code: "" });
    setCooldown(RESEND_SECONDS);
    setStep("code");
  }

  async function onCodeSubmit({ code }) {
    setServerError("");
    const { error } = await createClient().auth.verifyOtp({ phone, token: code, type: "sms" });
    if (error) {
      setServerError(translateAuthError(error));
      return;
    }
    router.replace(safeNext(next));
    router.refresh();
  }

  async function resend() {
    setServerError("");
    setResending(true);
    const error = await requestCode(phone, phoneForm.getValues("full_name")?.trim());
    setResending(false);
    if (error) {
      setServerError(translateAuthError(error));
      return;
    }
    setCooldown(RESEND_SECONDS);
  }

  function changeNumber() {
    setServerError("");
    setStep("phone");
  }

  if (step === "code") {
    const { register, handleSubmit, formState: { errors, isSubmitting } } = codeForm;
    return (
      <form onSubmit={handleSubmit(onCodeSubmit)} className="space-y-4" noValidate>
        <p className="text-center text-sm text-body/70">
          Мы отправили SMS с кодом на номер <strong className="whitespace-nowrap text-heading">{formatTjPhone(phone)}</strong>
        </p>
        <FormField id="code" label="Код из SMS" error={errors.code?.message}>
          <input
            id="code"
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete="one-time-code"
            maxLength={10}
            autoFocus
            placeholder="______"
            className="input text-center text-lg font-semibold tracking-[0.35em]"
            aria-describedby="code-error"
            {...register("code")}
          />
        </FormField>
        {serverError && <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">{serverError}</p>}
        <button type="submit" disabled={isSubmitting} className="btn-primary w-full">
          {isSubmitting ? "Проверяем…" : "Подтвердить"}
        </button>
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <button type="button" onClick={changeNumber} className="inline-flex items-center gap-1 text-body/70 hover:text-brand">
            <ArrowLeft size={14} /> Изменить номер
          </button>
          <button
            type="button"
            onClick={resend}
            disabled={cooldown > 0 || resending}
            className="font-semibold text-brand hover:underline disabled:cursor-not-allowed disabled:text-body/40 disabled:no-underline"
          >
            {cooldown > 0 ? `Отправить ещё раз (${cooldown} с)` : resending ? "Отправляем…" : "Отправить код ещё раз"}
          </button>
        </div>
      </form>
    );
  }

  const { register, handleSubmit, formState: { errors, isSubmitting } } = phoneForm;
  return (
    <>
      {intro}
      <form onSubmit={handleSubmit(onPhoneSubmit)} className="space-y-4" noValidate>
        {isRegister && (
          <FormField id="full_name" label="Имя" error={errors.full_name?.message}>
            <input id="full_name" autoComplete="name" className="input" aria-describedby="full_name-error" {...register("full_name")} />
          </FormField>
        )}
        <FormField id="phone" label="Номер телефона" error={errors.phone?.message}>
          <div className="flex">
            <span className="flex items-center rounded-l-xl border border-r-0 border-heading/15 bg-page/60 px-3 text-sm font-medium text-body/70" aria-hidden="true">+992</span>
            <input
              id="phone"
              type="tel"
              inputMode="tel"
              autoComplete="tel-national"
              placeholder="92 123 45 67"
              className="input !rounded-l-none"
              aria-describedby="phone-error"
              {...register("phone")}
            />
          </div>
        </FormField>
        {serverError && (
          <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">
            {serverError}
            {serverError.startsWith("Аккаунт с таким номером не найден") && (
              <> <Link href={`/register${next && next !== "/" ? `?next=${encodeURIComponent(next)}` : ""}`} className="font-semibold underline">Зарегистрироваться</Link></>
            )}
          </p>
        )}
        <button type="submit" disabled={isSubmitting} className="btn-primary w-full">
          {isSubmitting ? "Отправляем код…" : "Получить код"}
        </button>
        <p className="text-center text-xs text-body/60">
          Мы отправим SMS с кодом подтверждения.
          {isRegister && (
            <> Продолжая, вы соглашаетесь с <Link href="/offer" className="underline">офертой</Link> и{" "}
            <Link href="/privacy-policy" className="underline">политикой конфиденциальности</Link>.</>
          )}
        </p>
      </form>
      {extras}
    </>
  );
}
