"use client";

import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { profileSchema } from "@/lib/validations/account";
import { normalizeTjPhone } from "@/lib/utils/phone";
import { updateProfile } from "@/app/(store)/(account)/actions";
import FormField from "@/components/auth/FormField";

// loginPhone — номер, привязанный к аккаунту при входе по SMS: его нельзя менять в профиле.
const nameOnly = profileSchema.pick({ full_name: true });

export default function ProfileForm({ initial, email, loginPhone = "" }) {
  const [msg, setMsg] = useState(null);
  const [pending, start] = useTransition();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm({ resolver: zodResolver(loginPhone ? nameOnly : profileSchema), defaultValues: initial });

  const onSubmit = (values) =>
    start(async () => {
      setMsg(null);
      const phone = loginPhone ? normalizeTjPhone(loginPhone) ?? loginPhone : values.phone;
      const res = await updateProfile({ full_name: values.full_name, phone });
      setMsg(res.ok ? { ok: true, text: "Данные сохранены" } : { ok: false, text: res.error });
    });

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
      {email && (
        <FormField id="pf-email" label="Email">
          <input id="pf-email" className="input bg-page/60" value={email} disabled readOnly />
        </FormField>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="pf-name" label="Имя" error={errors.full_name?.message}>
          <input id="pf-name" className="input" autoComplete="name" {...register("full_name")} />
        </FormField>
        {loginPhone ? (
          <FormField id="pf-phone" label="Телефон">
            <input id="pf-phone" className="input bg-page/60" value={loginPhone} disabled readOnly />
            <p className="mt-1 text-xs text-body/60">На этот номер приходят коды для входа. Чтобы сменить номер, обратитесь в магазин.</p>
          </FormField>
        ) : (
          <FormField id="pf-phone" label="Телефон" error={errors.phone?.message}>
            <input id="pf-phone" className="input" type="tel" autoComplete="tel" {...register("phone")} />
          </FormField>
        )}
      </div>
      {msg && (
        <p className={`rounded-xl px-4 py-3 text-sm ${msg.ok ? "bg-tint text-heading" : "bg-rose-50 text-rose-700"}`} role={msg.ok ? "status" : "alert"}>
          {msg.text}
        </p>
      )}
      <button className="btn-primary w-full sm:w-auto" disabled={pending}>{pending ? "Сохраняем…" : "Сохранить"}</button>
    </form>
  );
}
