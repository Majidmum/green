-- =====================================================================
-- 15. Регистрация по номеру телефона (SMS-код) и вход через Google / Facebook
-- =====================================================================
-- Клиенты теперь регистрируются и входят по коду из SMS (Supabase Phone Auth + хук отправки SMS),
-- а также через аккаунт Google или Facebook. Почта и пароль остаются для сотрудников и старых аккаунтов.
--
-- Что меняется:
-- 1. Профиль берёт имя не только из full_name (форма регистрации), но и из name (Google / Facebook),
--    а телефон — из подтверждаемого номера аккаунта (auth.users.phone).
-- 2. При входе по SMS Supabase создаёт пользователя уже в момент запроса кода, ещё до подтверждения номера.
--    Чтобы в списке клиентов не появлялись пустые профили (ввели чужой или неверный номер и не подтвердили),
--    профиль для такого пользователя создаётся только после подтверждения номера (phone_confirmed_at).
-- 3. Уведомление «Новая регистрация» уходит один раз — когда профиль действительно создан.
--
-- Миграция безопасна для повторного запуска (create or replace, drop trigger if exists).

create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  v_name  text;
  v_phone text;
  v_count integer;
begin
  -- Вход по SMS: номер ещё не подтверждён → профиль создаст handle_phone_confirmed
  if nullif(new.email, '') is null and nullif(new.phone, '') is not null and new.phone_confirmed_at is null then
    return new;
  end if;

  v_name := left(coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
    nullif(trim(new.raw_user_meta_data ->> 'name'), ''),
    ''), 100);
  -- Приоритет у номера аккаунта: он подтверждён кодом из SMS. Метаданные (форма регистрации по почте) — запасной вариант.
  v_phone := coalesce(
    case when nullif(new.phone, '') is not null then '+' || regexp_replace(new.phone, '\D', '', 'g') end,
    nullif(new.raw_user_meta_data ->> 'phone', ''));

  -- Роль всегда customer: данные из raw_user_meta_data для роли НЕ используются.
  insert into public.profiles (id, full_name, phone, email, role)
  values (new.id, v_name, v_phone, nullif(new.email, ''), 'customer')
  on conflict (id) do nothing;
  get diagnostics v_count = row_count;

  if v_count > 0 then
    perform public.notify_staff(
      'new_user', 'Новая регистрация',
      coalesce(nullif(v_name, ''), v_phone, nullif(new.email, ''), 'Новый клиент'),
      jsonb_build_object('user_id', new.id), false
    );
  end if;
  return new;
end;
$$;

-- Профиль для входа по SMS создаётся в момент подтверждения номера кодом
create or replace function public.handle_phone_confirmed()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  v_name  text;
  v_phone text;
  v_count integer;
begin
  if nullif(new.phone, '') is null then
    return new;
  end if;

  v_name := left(coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
    nullif(trim(new.raw_user_meta_data ->> 'name'), ''),
    ''), 100);
  v_phone := '+' || regexp_replace(new.phone, '\D', '', 'g');

  insert into public.profiles (id, full_name, phone, email, role)
  values (new.id, v_name, v_phone, nullif(new.email, ''), 'customer')
  on conflict (id) do nothing;
  get diagnostics v_count = row_count;

  if v_count > 0 then
    perform public.notify_staff(
      'new_user', 'Новая регистрация',
      coalesce(nullif(v_name, ''), v_phone, 'Новый клиент'),
      jsonb_build_object('user_id', new.id), false
    );
  end if;
  return new;
end;
$$;

drop trigger if exists on_auth_user_phone_confirmed on auth.users;
create trigger on_auth_user_phone_confirmed
  after update on auth.users
  for each row
  when (old.phone_confirmed_at is null and new.phone_confirmed_at is not null)
  execute function public.handle_phone_confirmed();
