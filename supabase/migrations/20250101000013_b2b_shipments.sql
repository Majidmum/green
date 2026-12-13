-- ============================================================================
-- GREEN GARDEN — 013: B2B (оптовые клиенты) и отгрузки
-- ============================================================================
-- • b2b_clients  — оптовые клиенты (организации): реквизиты, скидка, отсрочка.
-- • shipments / shipment_items — отгрузка клиенту (товарная накладная).
-- • shipment_payments — оплаты по отгрузке (журнал только для добавления).
-- Остаток списывается только через _inv_move в той же транзакции (атомарно);
-- записи пишутся только через RPC, прямая запись из клиента закрыта.
-- ============================================================================

create table public.b2b_clients (
  id                 uuid primary key default gen_random_uuid(),
  name               text not null check (length(trim(name)) > 0),
  contact_person     text,
  phone              text,
  email              text,
  tax_id             text,                       -- ИНН
  address            text,
  discount_percent   numeric(5,2) not null default 0 check (discount_percent between 0 and 100),
  payment_terms_days integer not null default 0 check (payment_terms_days between 0 and 365),
  note               text,
  is_active          boolean not null default true,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index b2b_clients_name_idx on public.b2b_clients (name);

create sequence public.shipment_number_seq;

create table public.shipments (
  id               uuid primary key default gen_random_uuid(),
  shipment_number  text not null unique,
  client_id        uuid not null references public.b2b_clients (id) on delete restrict,
  shipment_date    date not null default current_date,
  status           text not null default 'shipped' check (status in ('shipped', 'cancelled')),
  client_discount  numeric(5,2) not null default 0,   -- скидка клиента на момент отгрузки
  total            numeric(14,2) not null default 0 check (total >= 0),
  paid_amount      numeric(14,2) not null default 0 check (paid_amount >= 0),
  vehicle          text,                              -- машина / водитель
  comment          text,
  created_by       uuid references public.profiles (id) on delete set null,
  cancelled_at     timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check (paid_amount <= total)
);
create index shipments_client_idx on public.shipments (client_id, shipment_date desc);
create index shipments_date_idx   on public.shipments (shipment_date desc);

create table public.shipment_items (
  id            uuid primary key default gen_random_uuid(),
  shipment_id   uuid not null references public.shipments (id) on delete cascade,
  product_id    uuid references public.products (id) on delete set null,
  product_name  text not null,
  unit          public.product_unit not null,
  quantity      numeric(12,3) not null check (quantity > 0),
  unit_price    numeric(12,2) not null check (unit_price >= 0),
  unit_cost     numeric(12,4) not null default 0,
  line_total    numeric(14,2) not null check (line_total >= 0)
);
create index shipment_items_ship_idx on public.shipment_items (shipment_id);

create table public.shipment_payments (
  id          uuid primary key default gen_random_uuid(),
  shipment_id uuid not null references public.shipments (id) on delete cascade,
  amount      numeric(14,2) not null check (amount > 0),
  method      text not null default 'cash' check (method in ('cash', 'transfer', 'other')),
  paid_at     timestamptz not null default now(),
  created_by  uuid references public.profiles (id) on delete set null
);
create index shipment_payments_ship_idx on public.shipment_payments (shipment_id);

create trigger b2b_clients_set_updated_at before update on public.b2b_clients
  for each row execute function public.set_updated_at();
create trigger shipments_set_updated_at before update on public.shipments
  for each row execute function public.set_updated_at();
create trigger shipment_payments_immutable before update or delete on public.shipment_payments
  for each row execute function public.forbid_mutation();

create trigger b2b_clients_audit after insert or update or delete on public.b2b_clients
  for each row execute function public.audit_row();
create trigger shipments_audit after insert or update on public.shipments
  for each row execute function public.audit_row();

-- ---------- RLS ------------------------------------------------------------
alter table public.b2b_clients       enable row level security;
alter table public.shipments         enable row level security;
alter table public.shipment_items    enable row level security;
alter table public.shipment_payments enable row level security;

create policy b2b_clients_select_staff on public.b2b_clients for select to authenticated
  using ((select public.is_staff()));
create policy b2b_clients_admin_write on public.b2b_clients for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
create policy shipments_select_staff on public.shipments for select to authenticated
  using ((select public.is_staff()));
create policy shipment_items_select_staff on public.shipment_items for select to authenticated
  using ((select public.is_staff()));
create policy shipment_payments_select_staff on public.shipment_payments for select to authenticated
  using ((select public.is_staff()));

revoke all on public.b2b_clients, public.shipments, public.shipment_items, public.shipment_payments
  from anon, authenticated;
grant select on public.b2b_clients, public.shipments, public.shipment_items, public.shipment_payments
  to authenticated;
grant insert, update, delete on public.b2b_clients to authenticated;   -- RLS: только админ

-- ---------- Создать отгрузку ----------------------------------------------
-- p_items: [{"product_id": "...", "quantity": 10, "unit_price": 12.5 | null}]
-- unit_price = null → цена товара со скидкой клиента.
create function public.create_shipment(
  p_client_id uuid,
  p_date      date,
  p_vehicle   text,
  p_comment   text,
  p_paid      numeric,
  p_items     jsonb
) returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  c        public.b2b_clients;
  r        record;
  pr       public.products;
  v_id     uuid := gen_random_uuid();
  v_num    text;
  v_date   date := coalesce(p_date, (now() at time zone 'Asia/Dushanbe')::date);
  v_price  numeric;
  v_cost   numeric;
  v_line   numeric;
  v_total  numeric := 0;
  v_paid   numeric := coalesce(p_paid, 0);
begin
  if not public.is_admin() then
    raise exception 'Недостаточно прав' using errcode = '42501';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Добавьте хотя бы одну позицию';
  end if;
  if v_paid < 0 then raise exception 'Оплата не может быть отрицательной'; end if;

  select * into c from public.b2b_clients where id = p_client_id;
  if not found then raise exception 'Клиент не найден'; end if;
  if not c.is_active then raise exception 'Клиент отключён — отгрузка невозможна'; end if;

  if (select count(distinct e ->> 'product_id') from jsonb_array_elements(p_items) e)
     <> jsonb_array_length(p_items) then
    raise exception 'Товар указан в нескольких строках — объедините количество';
  end if;

  v_num := 'SH-' || to_char(v_date, 'YYMMDD') || '-' || lpad(nextval('public.shipment_number_seq')::text, 4, '0');

  insert into public.shipments (id, shipment_number, client_id, shipment_date, client_discount,
                                vehicle, comment, created_by)
  values (v_id, v_num, c.id, v_date, c.discount_percent,
          nullif(trim(p_vehicle), ''), nullif(trim(p_comment), ''), auth.uid());

  -- Сортировка по товару — единый порядок блокировок, без взаимных блокировок
  for r in
    select (e ->> 'product_id')::uuid as pid,
           (e ->> 'quantity')::numeric as qty,
           nullif(e ->> 'unit_price', '')::numeric as price
    from jsonb_array_elements(p_items) e
    order by 1
  loop
    if r.qty is null or r.qty <= 0 then
      raise exception 'Количество должно быть больше 0';
    end if;
    if r.price is not null and r.price < 0 then
      raise exception 'Цена не может быть отрицательной';
    end if;
    select * into pr from public.products where id = r.pid;
    if not found then raise exception 'Товар не найден: %', r.pid; end if;

    v_price := coalesce(r.price, round(pr.price * (100 - c.discount_percent) / 100, 2));
    select coalesce(avg_cost, 0) into v_cost from public.inventory where product_id = r.pid;
    v_cost := coalesce(v_cost, 0);
    v_line := round(r.qty * v_price, 2);

    -- Недостаточный остаток → исключение 23514, вся отгрузка откатывается
    perform public._inv_move(r.pid, 'sale', -r.qty, v_cost, null, null, v_num, null,
                             'Отгрузка ' || c.name, now());

    insert into public.shipment_items (shipment_id, product_id, product_name, unit, quantity,
                                       unit_price, unit_cost, line_total)
    values (v_id, r.pid, pr.name, pr.unit, r.qty, v_price, v_cost, v_line);
    v_total := v_total + v_line;
  end loop;

  if v_paid > v_total then raise exception 'Оплата больше суммы отгрузки'; end if;
  update public.shipments set total = v_total, paid_amount = v_paid where id = v_id;
  if v_paid > 0 then
    insert into public.shipment_payments (shipment_id, amount, created_by) values (v_id, v_paid, auth.uid());
  end if;

  perform public.notify_staff('b2b_shipment', 'Отгрузка ' || v_num,
    format('%s · %s сом.', c.name, v_total), jsonb_build_object('shipment_id', v_id));
  return jsonb_build_object('id', v_id, 'number', v_num, 'total', v_total);
end;
$$;

-- ---------- Принять оплату по отгрузке ------------------------------------
create function public.add_shipment_payment(p_shipment_id uuid, p_amount numeric, p_method text default 'cash')
returns numeric
language plpgsql security definer set search_path = public
as $$
declare s public.shipments;
begin
  if not public.is_admin() then
    raise exception 'Недостаточно прав' using errcode = '42501';
  end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Сумма должна быть больше 0'; end if;
  select * into s from public.shipments where id = p_shipment_id for update;
  if not found then raise exception 'Отгрузка не найдена'; end if;
  if s.status <> 'shipped' then raise exception 'Отгрузка отменена'; end if;
  if s.paid_amount + p_amount > s.total then
    raise exception 'Сумма превышает долг (осталось: %)', s.total - s.paid_amount;
  end if;
  insert into public.shipment_payments (shipment_id, amount, method, created_by)
  values (s.id, p_amount, coalesce(p_method, 'cash'), auth.uid());
  update public.shipments set paid_amount = paid_amount + p_amount where id = s.id;
  return s.paid_amount + p_amount;
end;
$$;

-- ---------- Отменить отгрузку (товар возвращается на склад) ---------------
create function public.cancel_shipment(p_shipment_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare s public.shipments; i record;
begin
  if not public.is_admin() then
    raise exception 'Недостаточно прав' using errcode = '42501';
  end if;
  select * into s from public.shipments where id = p_shipment_id for update;
  if not found then raise exception 'Отгрузка не найдена'; end if;
  if s.status = 'cancelled' then raise exception 'Отгрузка уже отменена'; end if;
  if s.paid_amount > 0 then
    raise exception 'По отгрузке есть оплата (% сом.) — сначала оформите возврат денег клиенту', s.paid_amount;
  end if;
  for i in select * from public.shipment_items where shipment_id = s.id and product_id is not null order by product_id loop
    perform public._inv_move(i.product_id, 'sale_cancel', i.quantity, i.unit_cost, null, null,
                             s.shipment_number, null, 'Отмена отгрузки', now());
  end loop;
  update public.shipments set status = 'cancelled', cancelled_at = now() where id = s.id;
end;
$$;

revoke all on function public.create_shipment(uuid, date, text, text, numeric, jsonb) from public, anon;
revoke all on function public.add_shipment_payment(uuid, numeric, text) from public, anon;
revoke all on function public.cancel_shipment(uuid) from public, anon;
grant execute on function public.create_shipment(uuid, date, text, text, numeric, jsonb) to authenticated;
grant execute on function public.add_shipment_payment(uuid, numeric, text) to authenticated;
grant execute on function public.cancel_shipment(uuid) to authenticated;

-- ---------- Печатная форма (реквизиты на накладных) -----------------------
-- Не публичная: банковские реквизиты видят только сотрудники.
insert into public.store_settings (key, value, description, is_public) values
  ('print_form', jsonb_build_object(
     'legal_name', '', 'tax_id', '', 'bank', '', 'account', '', 'address', '',
     'director', '', 'accountant', '', 'footer', 'Товар получил, претензий по количеству и качеству не имею.',
     'show_signatures', true, 'copies_note', ''),
   'Реквизиты и подписи на печатных накладных', false)
on conflict (key) do nothing;
