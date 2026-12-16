-- =====================================================================
-- 0115 · Stock coordinado entre la web y la caja
-- La web y la caja usan la misma tabla de productos. Ahora:
--   1) Al hacer un pedido en la web, se RESERVA el stock (se descuenta en el momento).
--   2) Al cobrar ese pedido en la caja, la reserva se usa: no se descuenta dos veces.
--   3) Si el pedido se cancela, el stock vuelve solo.
--   4) Las reservas de pedidos que nadie retiró en 3 días se liberan solas.
-- Nota: reemplaza registrar_pedido de la web (Casarecce-web 0007).
-- =====================================================================

alter table pedidos add column if not exists reservado boolean not null default false;
alter table pedidos add column if not exists reserva jsonb not null default '[]'::jsonb;  -- [{producto_id, cantidad}]

-- ---------- Pedido de la web: se guarda y reserva el stock ----------
create or replace function registrar_pedido(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_nombre text := left(trim(coalesce(p ->> 'nombre', '')), 120);
  v_wa text := left(trim(coalesce(p ->> 'whatsapp', '')), 40);
  v_wa_digitos text := regexp_replace(v_wa, '\D', '', 'g');
  v_email text := nullif(lower(left(trim(coalesce(p ->> 'email', '')), 200)), '');
  v_items jsonb := p -> 'items';
  v_total numeric := coalesce((p ->> 'total')::numeric, 0);
  v_cliente clientes%rowtype;
  v_reserva jsonb := '[]'::jsonb;
  v_faltan jsonb := '[]'::jsonb;
  v_it record;
  v_prod productos%rowtype;
  v_q int;
begin
  if not permitir_intento('pedido', 10, 600) then return jsonb_build_object('ok', false, 'motivo', 'demasiados_intentos'); end if;
  if v_nombre = '' or length(v_wa_digitos) < 8 then return jsonb_build_object('ok', false, 'motivo', 'datos_invalidos'); end if;
  if jsonb_typeof(v_items) <> 'array' or jsonb_array_length(v_items) not between 1 and 60 then
    return jsonb_build_object('ok', false, 'motivo', 'datos_invalidos');
  end if;
  if v_total <= 0 or v_total > 10000000 then return jsonb_build_object('ok', false, 'motivo', 'datos_invalidos'); end if;

  -- Ficha del cliente: se busca por email o por WhatsApp; si falta el WhatsApp, se completa
  select * into v_cliente from clientes
   where (v_email is not null and lower(email) = v_email)
      or regexp_replace(coalesce(whatsapp, ''), '\D', '', 'g') = v_wa_digitos
   limit 1;
  if found then
    if v_cliente.whatsapp is null then
      begin
        update clientes set whatsapp = v_wa where id = v_cliente.id;
      exception when unique_violation then null;
      end;
    end if;
  else
    begin
      insert into clientes (nombre, whatsapp, email) values (v_nombre, v_wa, v_email) returning * into v_cliente;
    exception when unique_violation then v_cliente.id := null;
    end;
  end if;

  -- Reserva: por id del producto (o por nombre, si la web vieja no mandó el id). Se reserva lo que hay.
  for v_it in
    select coalesce(x.producto_id, (select id from productos where lower(nombre) = lower(trim(x.nombre)) limit 1)) as pid,
           sum(greatest(coalesce(x.cantidad, 0), 0))::int as cantidad
      from jsonb_to_recordset(v_items) as x(producto_id uuid, nombre text, cantidad int)
     group by 1 order by 1
  loop
    continue when v_it.pid is null or v_it.cantidad <= 0;
    select * into v_prod from productos where id = v_it.pid for update;
    continue when not found;
    v_q := least(v_it.cantidad, v_prod.stock);
    if v_q > 0 then
      update productos set stock = stock - v_q where id = v_prod.id;
      v_reserva := v_reserva || jsonb_build_array(jsonb_build_object('producto_id', v_prod.id, 'cantidad', v_q));
    end if;
    if v_q < v_it.cantidad then
      v_faltan := v_faltan || jsonb_build_array(jsonb_build_object('nombre', v_prod.nombre, 'quedan', v_prod.stock));
    end if;
  end loop;

  insert into pedidos (numero, cliente_id, nombre, whatsapp, email, items, subtotal, descuento, total,
                       codigo_descuento, cuando, entrega, pago, notas, reservado, reserva)
  values (left(coalesce(p ->> 'numero', ''), 20), v_cliente.id, v_nombre, v_wa, v_email, v_items,
          coalesce((p ->> 'subtotal')::numeric, v_total), coalesce((p ->> 'descuento')::numeric, 0), v_total,
          nullif(left(coalesce(p ->> 'codigo_descuento', ''), 12), ''), left(coalesce(p ->> 'cuando', ''), 120),
          left(coalesce(p ->> 'entrega', ''), 60), left(coalesce(p ->> 'pago', ''), 60),
          nullif(left(coalesce(p ->> 'notas', ''), 500), ''), jsonb_array_length(v_reserva) > 0, v_reserva);
  return jsonb_build_object('ok', true, 'faltan', v_faltan);
end $$;
revoke all on function registrar_pedido(jsonb) from public;
grant execute on function registrar_pedido(jsonb) to anon, authenticated;

-- ---------- Devolver la reserva al stock ----------
create or replace function devolver_reserva(p_pedido uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v pedidos%rowtype;
begin
  select * into v from pedidos where id = p_pedido for update;
  if not found or not v.reservado then return; end if;
  update productos pr set stock = least(99999, pr.stock + x.cantidad)
    from jsonb_to_recordset(v.reserva) as x(producto_id uuid, cantidad int)
   where pr.id = x.producto_id;
  update pedidos set reservado = false where id = v.id;
end $$;
revoke all on function devolver_reserva(uuid) from public, anon, authenticated;

-- Si el pedido se cancela (desde la web o la caja), el stock vuelve; si se entrega, la reserva ya se usó
create or replace function pedido_estado_reserva() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.estado is distinct from old.estado and old.reservado then
    if new.estado = 'cancelado' then
      update productos pr set stock = least(99999, pr.stock + x.cantidad)
        from jsonb_to_recordset(old.reserva) as x(producto_id uuid, cantidad int)
       where pr.id = x.producto_id;
      new.reservado := false;
    elsif new.estado = 'entregado' then
      new.reservado := false;
    end if;
  end if;
  -- Volver a abrir un pedido cancelado no vuelve a reservar: se cobra con lo que haya
  return new;
end $$;
drop trigger if exists pedidos_reserva on pedidos;
create trigger pedidos_reserva before update of estado on pedidos for each row execute function pedido_estado_reserva();

-- ---------- Cobrar un pedido de la web en la caja: se usa la reserva ----------
-- La venta de siempre queda como registrar_venta_base; esta la envuelve.
do $$
begin
  if not exists (select 1 from pg_proc where proname = 'registrar_venta_base') then
    alter function registrar_venta(jsonb) rename to registrar_venta_base;
  end if;
end $$;
revoke all on function registrar_venta_base(jsonb) from public, anon, authenticated;

create or replace function registrar_venta(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_pedido uuid := nullif(p ->> 'pedido_id', '')::uuid;
  v_ped pedidos%rowtype;
  r jsonb;
begin
  if rol_caja() is null then raise exception 'Sin permiso' using errcode = '42501'; end if;
  if v_pedido is not null and not exists (select 1 from ventas where id = nullif(p ->> 'id', '')::uuid) then
    select * into v_ped from pedidos where id = v_pedido for update;
    if found and v_ped.reservado then
      -- Lo reservado vuelve al stock y la venta lo descuenta como siempre (queda descontado una sola vez)
      perform devolver_reserva(v_pedido);
      r := registrar_venta_base(p);
      if coalesce((r ->> 'ok')::boolean, false) is false then
        -- No se pudo cobrar: el pedido queda reservado como estaba
        update productos pr set stock = greatest(0, pr.stock - x.cantidad)
          from jsonb_to_recordset(v_ped.reserva) as x(producto_id uuid, cantidad int)
         where pr.id = x.producto_id;
        update pedidos set reservado = true where id = v_pedido;
      end if;
      return r;
    end if;
  end if;
  return registrar_venta_base(p);
end $$;
revoke all on function registrar_venta(jsonb) from public, anon;
grant execute on function registrar_venta(jsonb) to authenticated;

-- ---------- Reservas de pedidos que nadie retiró ----------
create or replace function liberar_reservas_viejas() returns int
language plpgsql security definer set search_path = public as $$
declare v record; n int := 0;
begin
  for v in select id from pedidos where reservado and estado in ('nuevo', 'confirmado') and created_at < now() - interval '3 days' loop
    perform devolver_reserva(v.id);
    n := n + 1;
  end loop;
  if n > 0 then
    insert into auditoria (rol, accion, detalle, cat) values (null, 'Liberó reservas de la web', n || ' pedidos sin retirar (más de 3 días)', 'stock');
  end if;
  return n;
end $$;
revoke all on function liberar_reservas_viejas() from public, anon, authenticated;
select cron.unschedule('caja-liberar-reservas') where exists (select 1 from cron.job where jobname = 'caja-liberar-reservas');
select cron.schedule('caja-liberar-reservas', '15 3 * * *', $$ select public.liberar_reservas_viejas(); $$);

-- La caja ve los pedidos pendientes (ya tenía permiso de leer pedidos)
