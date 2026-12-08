-- =====================================================================
-- Бонусная карта: счёт клиента, история операций, начисление и списание
-- =====================================================================
-- • Карта создаётся каждому клиенту автоматически (номер GG + 8 цифр).
-- • Начисление: при статусе «Доставлен» — earn_percent % от суммы товаров, фактически оплаченной деньгами.
-- • Списание: при оформлении заказа, не более max_redeem_percent % от суммы товаров (целые сомони).
-- • Отмена заказа возвращает списанные бонусы; возврат товара отзывает пропорциональную часть начисленных.
-- • Все изменения баланса — только через функции/триггеры БД; клиент баланс напрямую менять не может.

create sequence public.loyalty_card_seq start 10000001;

create table public.loyalty_accounts (
  user_id         uuid primary key references public.profiles (id) on delete cascade,
  card_number     text not null unique,
  balance         numeric(12,2) not null default 0 check (balance >= 0),
  lifetime_earned numeric(12,2) not null default 0 check (lifetime_earned >= 0),
  created_at      timestamptz not null default now()
);

create table public.loyalty_transactions (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.profiles (id) on delete cascade,
  order_id      uuid references public.orders (id) on delete set null,
  kind          text not null check (kind in ('earn', 'spend', 'refund', 'revoke')),
  amount        numeric(12,2) not null,      -- со знаком: + начисление, − списание
  balance_after numeric(12,2) not null,
  note          text,
  created_at    timestamptz not null default now()
);
create index loyalty_tx_user_idx on public.loyalty_transactions (user_id, created_at desc);

alter table public.orders
  add column bonus_spent  numeric(12,2) not null default 0 check (bonus_spent >= 0),
  add column bonus_earned numeric(12,2) not null default 0 check (bonus_earned >= 0);

alter table public.loyalty_accounts     enable row level security;
alter table public.loyalty_transactions enable row level security;

create policy loyalty_acc_select_own on public.loyalty_accounts for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_staff()));
create policy loyalty_tx_select_own on public.loyalty_transactions for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_staff()));

revoke all on public.loyalty_accounts, public.loyalty_transactions from anon, authenticated;
grant select on public.loyalty_accounts, public.loyalty_transactions to authenticated;

-- Настройки программы (меняются в админке «Настройки → Бонусная программа»)
insert into public.store_settings (key, value, description, is_public)
values ('loyalty', '{"enabled": true, "earn_percent": 3, "max_redeem_percent": 30}'::jsonb,
        'Бонусная программа: начисление и лимит списания, %', true)
on conflict (key) do nothing;

-- ---------- Служебные функции ---------------------------------------------
create function public._loyalty_cfg()
returns jsonb
language sql stable security definer set search_path = public
as $$
  select coalesce((select value from public.store_settings where key = 'loyalty'),
                  '{"enabled": true, "earn_percent": 3, "max_redeem_percent": 30}'::jsonb);
$$;

create function public._loyalty_ensure(p_user uuid)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not exists (select 1 from public.loyalty_accounts where user_id = p_user) then
    insert into public.loyalty_accounts (user_id, card_number)
    values (p_user, 'GG' || lpad(nextval('public.loyalty_card_seq')::text, 8, '0'))
    on conflict (user_id) do nothing;
  end if;
end;
$$;

-- Карта для каждого нового клиента
create function public.loyalty_on_profile()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if new.role = 'customer' then
    perform public._loyalty_ensure(new.id);
  end if;
  return new;
end;
$$;
create trigger profiles_loyalty after insert on public.profiles
  for each row execute function public.loyalty_on_profile();

-- Карты для уже существующих клиентов
insert into public.loyalty_accounts (user_id, card_number)
select id, 'GG' || lpad(nextval('public.loyalty_card_seq')::text, 8, '0')
from public.profiles where role = 'customer'
on conflict (user_id) do nothing;

-- ---------- Начисление при доставке / возврат при отмене ------------------
create function public.loyalty_on_order_status()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  v_cfg    jsonb := public._loyalty_cfg();
  v_earn   numeric;
  v_bal    numeric;
begin
  if new.status = 'delivered' and old.status is distinct from 'delivered'
     and coalesce((v_cfg ->> 'enabled')::boolean, false) then
    v_earn := floor(greatest(new.subtotal - new.promo_discount - new.bonus_spent, 0)
                    * coalesce((v_cfg ->> 'earn_percent')::numeric, 0)) / 100;
    if v_earn > 0 then
      perform public._loyalty_ensure(new.user_id);
      update public.loyalty_accounts
         set balance = balance + v_earn, lifetime_earned = lifetime_earned + v_earn
       where user_id = new.user_id
      returning balance into v_bal;
      insert into public.loyalty_transactions (user_id, order_id, kind, amount, balance_after, note)
      values (new.user_id, new.id, 'earn', v_earn, v_bal, 'Начисление за заказ ' || new.order_number);
      update public.orders set bonus_earned = v_earn where id = new.id;
      perform public.notify_user(new.user_id, 'bonus', 'Начислены бонусы',
        '+' || v_earn || ' бонусов за заказ ' || new.order_number,
        jsonb_build_object('order_id', new.id));
    end if;
  end if;

  if new.status = 'cancelled' and old.status is distinct from 'cancelled' and new.bonus_spent > 0 then
    perform public._loyalty_ensure(new.user_id);
    update public.loyalty_accounts set balance = balance + new.bonus_spent
     where user_id = new.user_id returning balance into v_bal;
    insert into public.loyalty_transactions (user_id, order_id, kind, amount, balance_after, note)
    values (new.user_id, new.id, 'refund', new.bonus_spent, v_bal, 'Возврат бонусов: заказ ' || new.order_number || ' отменён');
  end if;
  return null;
end;
$$;
create trigger orders_loyalty after update of status on public.orders
  for each row execute function public.loyalty_on_order_status();

-- Возврат товара: отзываем пропорциональную часть начисленных бонусов (не глубже нуля)
create function public.loyalty_on_return()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  o public.orders%rowtype;
  v_base numeric;
  v_rev  numeric;
  v_bal  numeric;
begin
  select * into o from public.orders where id = new.order_id;
  v_base := o.subtotal - o.promo_discount;
  if o.bonus_earned > 0 and v_base > 0 then
    select least(round(o.bonus_earned * least(new.refund_amount / v_base, 1), 2), balance)
      into v_rev from public.loyalty_accounts where user_id = o.user_id for update;
    if coalesce(v_rev, 0) > 0 then
      update public.loyalty_accounts set balance = balance - v_rev
       where user_id = o.user_id returning balance into v_bal;
      insert into public.loyalty_transactions (user_id, order_id, kind, amount, balance_after, note)
      values (o.user_id, o.id, 'revoke', -v_rev, v_bal, 'Возврат товара по заказу ' || o.order_number);
    end if;
  end if;
  return null;
end;
$$;
create trigger order_returns_loyalty after insert on public.order_returns
  for each row execute function public.loyalty_on_return();

-- ---------- Данные карты для профиля и оформления -------------------------
create function public.my_loyalty()
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_cfg jsonb := public._loyalty_cfg();
  v_acc public.loyalty_accounts%rowtype;
begin
  if v_uid is null then
    raise exception 'Требуется авторизация' using errcode = '28000';
  end if;
  perform public._loyalty_ensure(v_uid);
  select * into v_acc from public.loyalty_accounts where user_id = v_uid;
  return jsonb_build_object(
    'enabled', coalesce((v_cfg ->> 'enabled')::boolean, false),
    'earn_percent', coalesce((v_cfg ->> 'earn_percent')::numeric, 0),
    'max_redeem_percent', coalesce((v_cfg ->> 'max_redeem_percent')::numeric, 0),
    'card_number', v_acc.card_number,
    'balance', v_acc.balance,
    'lifetime_earned', v_acc.lifetime_earned,
    'transactions', coalesce((
      select jsonb_agg(t order by t.created_at desc) from (
        select kind, amount, balance_after, note, created_at, order_id
        from public.loyalty_transactions where user_id = v_uid
        order by created_at desc limit 20
      ) t), '[]'::jsonb)
  );
end;
$$;

revoke all on function public._loyalty_cfg(), public._loyalty_ensure(uuid),
  public.loyalty_on_profile(), public.loyalty_on_order_status(), public.loyalty_on_return()
  from public, anon, authenticated;
revoke all on function public.my_loyalty() from public, anon;
grant execute on function public.my_loyalty() to authenticated;

-- ---------- create_order: теперь умеет списывать бонусы -------------------
create or replace function public.create_order(p jsonb)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_uid       uuid := auth.uid();
  v_profile   public.profiles%rowtype;
  v_idem      text := nullif(trim(p ->> 'idempotency_key'), '');
  v_existing  public.orders%rowtype;
  v_dtype     public.delivery_type;
  v_pay       public.payment_method;
  v_zone      public.delivery_zones%rowtype;
  v_name      text;
  v_phone     text;
  v_addr      text;
  v_date      date;
  v_today     date := (now() at time zone 'Asia/Dushanbe')::date;
  v_order_id  uuid;
  v_number    text;
  v_subtotal  numeric := 0;
  v_fee       numeric := 0;
  v_promo_id  uuid;
  v_promo_amt numeric := 0;
  v_promo_err text;
  v_total     numeric;
  r           record;
  v_prod      public.products%rowtype;
  v_stock     numeric;
  v_cost      numeric;
  v_price     numeric;
  v_bonus     numeric := 0;
  v_lcfg      jsonb;
  v_acc       public.loyalty_accounts%rowtype;
begin
  if v_uid is null then
    raise exception 'Требуется авторизация' using errcode = '28000';
  end if;
  select * into v_profile from public.profiles where id = v_uid and is_active;
  if not found then
    raise exception 'Аккаунт недоступен' using errcode = '42501';
  end if;

  -- Повторная отправка той же формы
  if v_idem is not null then
    select * into v_existing from public.orders where user_id = v_uid and idempotency_key = v_idem;
    if found then
      return jsonb_build_object('order_id', v_existing.id, 'order_number', v_existing.order_number,
                                'total', v_existing.total, 'duplicate', true);
    end if;
  end if;

  if p -> 'items' is null or jsonb_typeof(p -> 'items') <> 'array'
     or jsonb_array_length(p -> 'items') = 0 then
    raise exception 'Корзина пуста';
  end if;

  v_dtype := (p ->> 'delivery_type')::public.delivery_type;
  v_pay   := (p ->> 'payment_method')::public.payment_method;
  if not ((v_dtype = 'delivery' and v_pay = 'cash_on_delivery')
       or (v_dtype = 'pickup'   and v_pay = 'pay_on_pickup')) then
    raise exception 'Выбранный способ оплаты недоступен для этого способа получения';
  end if;

  v_name  := coalesce(nullif(trim(p ->> 'customer_name'), ''),  nullif(trim(v_profile.full_name), ''));
  v_phone := coalesce(nullif(trim(p ->> 'customer_phone'), ''), nullif(trim(v_profile.phone), ''));
  if v_name is null or v_phone is null then
    raise exception 'Укажите имя и телефон';
  end if;

  v_date := coalesce(nullif(p ->> 'delivery_date', '')::date, v_today);
  if v_date < v_today then
    raise exception 'Дата получения не может быть в прошлом';
  end if;

  if v_dtype = 'delivery' then
    select * into v_zone from public.delivery_zones
    where id = nullif(p ->> 'delivery_zone_id', '')::uuid and is_active;
    if not found then raise exception 'Выберите зону доставки'; end if;
    v_addr := nullif(trim(p ->> 'delivery_address'), '');
    if v_addr is null then raise exception 'Укажите адрес доставки'; end if;
  end if;

  insert into public.orders (
    user_id, delivery_type, payment_method, customer_name, customer_phone,
    delivery_zone_id, address_id, delivery_address, delivery_date, delivery_time_slot,
    comment, idempotency_key
  ) values (
    v_uid, v_dtype, v_pay, v_name, v_phone,
    case when v_dtype = 'delivery' then v_zone.id end,
    nullif(p ->> 'address_id', '')::uuid, v_addr, v_date,
    nullif(trim(p ->> 'delivery_time_slot'), ''),
    nullif(trim(p ->> 'comment'), ''), v_idem
  ) returning id, order_number into v_order_id, v_number;

  -- Позиции: группируем дубли, сортируем для единого порядка блокировок
  for r in
    select (e ->> 'product_id')::uuid as pid, sum((e ->> 'quantity')::numeric) as qty
    from jsonb_array_elements(p -> 'items') e
    group by 1 order by 1
  loop
    if r.qty is null or r.qty <= 0 then
      raise exception 'Количество должно быть больше 0';
    end if;

    select * into v_prod from public.products where id = r.pid;
    if not found or not v_prod.is_active then
      raise exception 'Товар недоступен для заказа';
    end if;
    if v_prod.unit in ('pcs', 'pack') and r.qty <> trunc(r.qty) then
      raise exception 'Количество товара «%» должно быть целым', v_prod.name;
    end if;

    select quantity, avg_cost into v_stock, v_cost
    from public.inventory where product_id = r.pid for update;
    if v_stock is null or v_stock < r.qty then
      raise exception 'Недостаточно товара «%» (доступно: %)', v_prod.name, coalesce(v_stock, 0)
        using errcode = '23514';
    end if;

    v_price := public.product_effective_price(r.pid);

    insert into public.order_items (
      order_id, product_id, product_name, unit, quantity, unit_price, unit_cost, line_total
    ) values (
      v_order_id, r.pid, v_prod.name, v_prod.unit, r.qty, v_price, v_cost, round(v_price * r.qty, 2)
    );
    v_subtotal := v_subtotal + round(v_price * r.qty, 2);

    perform public._inv_move(r.pid, 'sale', -r.qty, v_cost, v_order_id, null, null, null, null, now());
    update public.products set sales_count = sales_count + 1 where id = r.pid;
  end loop;

  if v_dtype = 'delivery' then
    if v_subtotal < v_zone.min_order_total then
      raise exception 'Минимальная сумма заказа для зоны «%»: % сом.', v_zone.name, v_zone.min_order_total;
    end if;
    v_fee := case when v_zone.free_delivery_from is not null and v_subtotal >= v_zone.free_delivery_from
                  then 0 else v_zone.delivery_fee end;
  end if;

  if nullif(trim(p ->> 'promo_code'), '') is not null then
    select pc.promo_id, pc.discount, pc.error into v_promo_id, v_promo_amt, v_promo_err
    from public._promo_check(p ->> 'promo_code', v_uid, v_subtotal) pc;
    if v_promo_err is not null then raise exception '%', v_promo_err; end if;

    update public.promo_codes set used_count = used_count + 1
    where id = v_promo_id and (usage_limit is null or used_count < usage_limit);
    if not found then raise exception 'Промокод больше недоступен'; end if;
  end if;

  -- Оплата бонусами: не больше max_redeem_percent от суммы товаров после промокода, целыми сомони
  if coalesce((p ->> 'use_bonus')::boolean, false) then
    select value into v_lcfg from public.store_settings where key = 'loyalty';
    if coalesce((v_lcfg ->> 'enabled')::boolean, false) then
      perform public._loyalty_ensure(v_uid);
      select * into v_acc from public.loyalty_accounts where user_id = v_uid for update;
      v_bonus := least(
        floor(v_acc.balance),
        floor(greatest(v_subtotal - v_promo_amt, 0) * coalesce((v_lcfg ->> 'max_redeem_percent')::numeric, 30) / 100)
      );
      if v_bonus > 0 then
        update public.loyalty_accounts set balance = balance - v_bonus where user_id = v_uid;
        insert into public.loyalty_transactions (user_id, order_id, kind, amount, balance_after, note)
        values (v_uid, v_order_id, 'spend', -v_bonus, v_acc.balance - v_bonus, 'Оплата заказа ' || v_number);
      else
        v_bonus := 0;
      end if;
    end if;
  end if;

  v_total := greatest(v_subtotal - v_promo_amt, 0) + v_fee - v_bonus;

  update public.orders
     set subtotal = v_subtotal, promo_code_id = v_promo_id, promo_discount = v_promo_amt,
         delivery_fee = v_fee, total = v_total, bonus_spent = v_bonus
   where id = v_order_id;

  perform public.notify_user(v_uid, 'order_created', 'Заказ принят',
    'Заказ ' || v_number || ' принят в обработку',
    jsonb_build_object('order_id', v_order_id));
  perform public.notify_staff('new_order', 'Новый заказ ' || v_number,
    format('Сумма: %s сом., %s', v_total, v_name),
    jsonb_build_object('order_id', v_order_id));

  return jsonb_build_object('order_id', v_order_id, 'order_number', v_number,
                            'total', v_total, 'bonus_spent', v_bonus, 'duplicate', false);

exception
  when unique_violation then
    -- Параллельная отправка той же формы: возвращаем уже созданный заказ
    if v_idem is not null then
      select * into v_existing from public.orders where user_id = v_uid and idempotency_key = v_idem;
      if found then
        return jsonb_build_object('order_id', v_existing.id, 'order_number', v_existing.order_number,
                                  'total', v_existing.total, 'duplicate', true);
      end if;
    end if;
    raise;
end;
$$;

revoke all on function public.create_order(jsonb) from public, anon;
grant execute on function public.create_order(jsonb) to authenticated;
