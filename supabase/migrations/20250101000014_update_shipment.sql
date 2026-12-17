-- ============================================================================
-- GREEN GARDEN — 014: редактирование отгрузки
-- ============================================================================
-- Атомарно: старые позиции возвращаются на склад, новые списываются заново
-- (всё в одной транзакции). Нехватка остатка откатывает всё изменение.
-- Нельзя уменьшить сумму ниже уже принятой оплаты.
-- ============================================================================
create function public.update_shipment(
  p_shipment_id uuid,
  p_client_id   uuid,
  p_date        date,
  p_vehicle     text,
  p_comment     text,
  p_items       jsonb
) returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  s        public.shipments;
  c        public.b2b_clients;
  r        record;
  pr       public.products;
  v_price  numeric;
  v_cost   numeric;
  v_line   numeric;
  v_total  numeric := 0;
begin
  if not public.is_admin() then
    raise exception 'Недостаточно прав' using errcode = '42501';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Добавьте хотя бы одну позицию';
  end if;

  select * into s from public.shipments where id = p_shipment_id for update;
  if not found then raise exception 'Отгрузка не найдена'; end if;
  if s.status <> 'shipped' then raise exception 'Отменённую отгрузку редактировать нельзя'; end if;

  select * into c from public.b2b_clients where id = p_client_id;
  if not found then raise exception 'Клиент не найден'; end if;
  if not c.is_active and c.id <> s.client_id then
    raise exception 'Клиент отключён — выберите другого';
  end if;

  if (select count(distinct e ->> 'product_id') from jsonb_array_elements(p_items) e)
     <> jsonb_array_length(p_items) then
    raise exception 'Товар указан в нескольких строках — объедините количество';
  end if;

  -- 1) вернуть на склад прежние позиции
  for r in select * from public.shipment_items where shipment_id = s.id and product_id is not null order by product_id loop
    perform public._inv_move(r.product_id, 'sale_cancel', r.quantity, r.unit_cost, null, null,
                             s.shipment_number, null, 'Изменение отгрузки: возврат', now());
  end loop;
  delete from public.shipment_items where shipment_id = s.id;

  -- 2) списать новые позиции
  for r in
    select (e ->> 'product_id')::uuid as pid,
           (e ->> 'quantity')::numeric as qty,
           nullif(e ->> 'unit_price', '')::numeric as price
    from jsonb_array_elements(p_items) e
    order by 1
  loop
    if r.qty is null or r.qty <= 0 then raise exception 'Количество должно быть больше 0'; end if;
    if r.price is not null and r.price < 0 then raise exception 'Цена не может быть отрицательной'; end if;
    select * into pr from public.products where id = r.pid;
    if not found then raise exception 'Товар не найден: %', r.pid; end if;

    v_price := coalesce(r.price, round(pr.price * (100 - c.discount_percent) / 100, 2));
    select coalesce(avg_cost, 0) into v_cost from public.inventory where product_id = r.pid;
    v_cost := coalesce(v_cost, 0);
    v_line := round(r.qty * v_price, 2);

    perform public._inv_move(r.pid, 'sale', -r.qty, v_cost, null, null, s.shipment_number, null,
                             'Изменение отгрузки ' || c.name, now());
    insert into public.shipment_items (shipment_id, product_id, product_name, unit, quantity,
                                       unit_price, unit_cost, line_total)
    values (s.id, r.pid, pr.name, pr.unit, r.qty, v_price, v_cost, v_line);
    v_total := v_total + v_line;
  end loop;

  if v_total < s.paid_amount then
    raise exception 'Новая сумма (%) меньше уже оплаченной (%)', v_total, s.paid_amount;
  end if;

  update public.shipments
     set client_id = c.id, client_discount = c.discount_percent,
         shipment_date = coalesce(p_date, shipment_date),
         vehicle = nullif(trim(p_vehicle), ''), comment = nullif(trim(p_comment), ''),
         total = v_total
   where id = s.id;
  return jsonb_build_object('id', s.id, 'number', s.shipment_number, 'total', v_total);
end;
$$;

revoke all on function public.update_shipment(uuid, uuid, date, text, text, jsonb) from public, anon;
grant execute on function public.update_shipment(uuid, uuid, date, text, text, jsonb) to authenticated;
