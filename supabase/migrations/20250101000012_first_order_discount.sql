-- =====================================================================
-- Скидка на первый заказ
-- =====================================================================
-- • Настройка store_settings.first_order: {"enabled": true, "percent": 20} (меняется в админке).
-- • Скидка — процент от суммы товаров (без доставки) для клиента без других неотменённых заказов.
-- • Не суммируется с промокодом: действует более выгодная. Отменённый первый заказ скидку не «сжигает».
-- • Сумма записывается в orders.promo_discount (все расчёты возвратов и бонусов уже учитывают её)
--   и отдельно в orders.first_order_discount — чтобы показывать как «Скидка на первый заказ».

alter table public.orders
  add column first_order_discount numeric(12,2) not null default 0 check (first_order_discount >= 0);

insert into public.store_settings (key, value, description, is_public)
values ('first_order', '{"enabled": true, "percent": 20}'::jsonb, 'Скидка на первый заказ, %', true)
on conflict (key) do nothing;

-- Для сайта: действует ли акция и может ли ею воспользоваться текущий клиент (гостю показываем как возможную)
create function public.first_order_info()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  v_cfg jsonb;
  v_uid uuid := auth.uid();
  v_ok  boolean;
begin
  select value into v_cfg from public.store_settings where key = 'first_order';
  if not coalesce((v_cfg ->> 'enabled')::boolean, false) then
    return jsonb_build_object('enabled', false, 'percent', 0, 'eligible', false);
  end if;
  v_ok := v_uid is null or not exists (select 1 from public.orders where user_id = v_uid and status <> 'cancelled');
  return jsonb_build_object('enabled', true, 'percent', coalesce((v_cfg ->> 'percent')::numeric, 0), 'eligible', v_ok);
end;
$$;
revoke all on function public.first_order_info() from public;
grant execute on function public.first_order_info() to anon, authenticated;

-- ---------- create_order с учётом скидки на первый заказ ------------------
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
  v_fcfg      jsonb;
  v_first     numeric := 0;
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

  -- Скидка на первый заказ: процент от суммы товаров, если у клиента нет других неотменённых заказов.
  -- Блокировка по клиенту: два одновременных заказа не получат скидку оба.
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 0));
  select value into v_fcfg from public.store_settings where key = 'first_order';
  if coalesce((v_fcfg ->> 'enabled')::boolean, false)
     and not exists (select 1 from public.orders o
                      where o.user_id = v_uid and o.status <> 'cancelled' and o.id <> v_order_id) then
    v_first := round(v_subtotal * coalesce((v_fcfg ->> 'percent')::numeric, 0) / 100, 2);
  end if;

  -- Промокод и скидка на первый заказ не суммируются: действует та, что выгоднее клиенту
  if nullif(trim(p ->> 'promo_code'), '') is not null then
    select pc.promo_id, pc.discount, pc.error into v_promo_id, v_promo_amt, v_promo_err
    from public._promo_check(p ->> 'promo_code', v_uid, v_subtotal) pc;
    if v_promo_err is not null then raise exception '%', v_promo_err; end if;

    if v_first > 0 and v_promo_amt <= v_first then
      v_promo_id := null;       -- скидка на первый заказ выгоднее: промокод не расходуем
      v_promo_amt := 0;
    else
      update public.promo_codes set used_count = used_count + 1
      where id = v_promo_id and (usage_limit is null or used_count < usage_limit);
      if not found then raise exception 'Промокод больше недоступен'; end if;
      v_first := 0;             -- промокод выгоднее
    end if;
  end if;

  -- Оплата бонусами: не больше max_redeem_percent от суммы товаров после промокода, целыми сомони
  if coalesce((p ->> 'use_bonus')::boolean, false) then
    select value into v_lcfg from public.store_settings where key = 'loyalty';
    if coalesce((v_lcfg ->> 'enabled')::boolean, false) then
      perform public._loyalty_ensure(v_uid);
      select * into v_acc from public.loyalty_accounts where user_id = v_uid for update;
      v_bonus := least(
        floor(v_acc.balance),
        floor(greatest(v_subtotal - v_promo_amt - v_first, 0) * coalesce((v_lcfg ->> 'max_redeem_percent')::numeric, 30) / 100)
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

  v_total := greatest(v_subtotal - v_promo_amt - v_first, 0) + v_fee - v_bonus;

  update public.orders
     set subtotal = v_subtotal, promo_code_id = v_promo_id, promo_discount = v_promo_amt + v_first, first_order_discount = v_first,
         delivery_fee = v_fee, total = v_total, bonus_spent = v_bonus
   where id = v_order_id;

  perform public.notify_user(v_uid, 'order_created', 'Заказ принят',
    'Заказ ' || v_number || ' принят в обработку',
    jsonb_build_object('order_id', v_order_id));
  perform public.notify_staff('new_order', 'Новый заказ ' || v_number,
    format('Сумма: %s сом., %s', v_total, v_name),
    jsonb_build_object('order_id', v_order_id));

  return jsonb_build_object('order_id', v_order_id, 'order_number', v_number,
                            'total', v_total, 'bonus_spent', v_bonus, 'first_order_discount', v_first, 'duplicate', false);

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
