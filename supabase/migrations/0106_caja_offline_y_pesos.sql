-- =====================================================================
-- CASARECCE CAJA · 0106 · Ventas sin internet + plata en pesos enteros
--
-- 1) Plata: todo en pesos enteros y porcentajes enteros. El recargo y el
--    descuento se calculan con la MISMA cuenta en la pantalla y en la base:
--      con recargo = redondear(monto × (100 + %) / 100)
--      sin recargo = redondear(monto × 100 / (100 + %))
--    (numeric es exacto; nunca se multiplica por 1,10).
-- 2) Ventas sin internet: cada venta trae su propio id (lo inventa la caja).
--    Si llega dos veces, la segunda no hace nada (no se duplica). Si viene
--    marcada "sin_conexion", se respeta la hora en que se vendió y no se
--    rechaza por stock (la mercadería ya se entregó): el stock queda en 0
--    y se anota en el registro.
-- =====================================================================

-- ---------- Recargo por medio, en % entero ----------
create or replace function recargo_pct(p_medio text) returns int
language sql immutable as $$ select case p_medio when 'tarjeta' then 10 else 0 end $$;

create or replace function con_recargo(p_monto numeric, p_medio text) returns numeric
language sql immutable as $$ select round(p_monto * (100 + recargo_pct(p_medio)) / 100) $$;

create or replace function sin_recargo(p_monto numeric, p_medio text) returns numeric
language sql immutable as $$ select round(p_monto * 100 / (100 + recargo_pct(p_medio))) $$;

-- La versión vieja (0,10) queda para lo que ya la use, pero calculada desde el % entero
create or replace function recargo_medio(p_medio text) returns numeric
language sql immutable as $$ select recargo_pct(p_medio)::numeric / 100 $$;

-- ---------------------------------------------------------------------
-- VENTA
-- p = { id?, items: [{producto_id, cantidad}], medio, origen, pedido_id?,
--       descuento_pct? (entero), pin_dueno?, mixto?: {medio2, monto1},
--       sena?: {cliente, abona}, sin_conexion?: true, creada?: fecha }
-- ---------------------------------------------------------------------
create or replace function registrar_venta(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_rol text := rol_caja();
  v_id uuid := coalesce(nullif(p ->> 'id', '')::uuid, gen_random_uuid());
  v_offline boolean := coalesce((p ->> 'sin_conexion')::boolean, false);
  v_cuando timestamptz := now();
  v_nota text := '';
  v_medio text := p ->> 'medio';
  v_medio2 text := p -> 'mixto' ->> 'medio2';
  v_desc numeric := coalesce(nullif(p ->> 'descuento_pct', '')::numeric, 0);
  v_origen text := coalesce(nullif(p ->> 'origen', ''), 'local');
  v_pedido uuid := nullif(p ->> 'pedido_id', '')::uuid;
  v_cliente text := nullif(left(trim(coalesce(p -> 'sena' ->> 'cliente', '')), 120), '');
  v_it record;
  v_prod productos%rowtype;
  v_sub numeric := 0;
  v_neto numeric;
  v_lleno numeric;
  v_x numeric;
  v_b1 numeric;
  v_b2 numeric;
  v_saldo numeric := 0;
  v_pagos jsonb;
  v_ahora numeric;
  v_faltaron text := '';
  v_ya ventas%rowtype;
begin
  if v_rol is null then raise exception 'Sin permiso' using errcode = '42501'; end if;

  -- Ya llegó antes (la caja reintentó): se devuelve lo que se guardó, sin repetir nada
  select * into v_ya from ventas where id = v_id;
  if found then
    return jsonb_build_object('ok', true, 'id', v_ya.id, 'creada', v_ya.creada, 'total', v_ya.total,
                              'ahora', v_ya.total - v_ya.saldo, 'saldo', v_ya.saldo, 'repetida', true);
  end if;

  if jsonb_typeof(p -> 'items') is distinct from 'array' or jsonb_array_length(p -> 'items') not between 1 and 60 then
    return jsonb_build_object('ok', false, 'motivo', 'datos_invalidos');
  end if;
  if v_medio not in ('efectivo', 'transferencia', 'qr', 'tarjeta') or v_origen not in ('local', 'web')
     or v_desc not between 0 and 100 or v_desc <> trunc(v_desc) then
    return jsonb_build_object('ok', false, 'motivo', 'datos_invalidos');
  end if;
  if v_desc > 0 and not autoriza_dueno(p ->> 'pin_dueno') then
    return jsonb_build_object('ok', false, 'motivo', 'descuento_sin_autorizacion');
  end if;

  -- Hora de la venta: si se hizo sin internet, la hora real (hasta 3 días atrás).
  -- Si ese día ya se cerró, entra hoy y se aclara en el registro.
  if v_offline and nullif(p ->> 'creada', '') is not null then
    v_cuando := least(now(), greatest(now() - interval '3 days', (p ->> 'creada')::timestamptz));
    if exists (select 1 from cierres_dia where dia = dia_ar(v_cuando)) then
      v_nota := ' · vendida sin internet el ' || to_char(v_cuando at time zone 'America/Argentina/Tucuman', 'DD/MM HH24:MI');
      v_cuando := now();
    end if;
  end if;

  for v_it in
    select x.producto_id, sum(x.cantidad)::int as cantidad
      from jsonb_to_recordset(p -> 'items') as x(producto_id uuid, cantidad int)
     group by x.producto_id order by x.producto_id
  loop
    if v_it.cantidad is null or v_it.cantidad <= 0 then return jsonb_build_object('ok', false, 'motivo', 'datos_invalidos'); end if;
    select * into v_prod from productos where id = v_it.producto_id for update;
    if not found then return jsonb_build_object('ok', false, 'motivo', 'producto_inexistente'); end if;
    if v_prod.stock < v_it.cantidad then
      if not v_offline then
        return jsonb_build_object('ok', false, 'motivo', 'sin_stock', 'producto', v_prod.nombre, 'quedan', v_prod.stock);
      end if;
      v_faltaron := v_faltaron || ' · faltó stock de ' || v_prod.nombre;
    end if;
    v_sub := v_sub + round(v_prod.precio) * v_it.cantidad;
  end loop;

  v_neto := v_sub - round(v_sub * v_desc / 100);
  v_lleno := con_recargo(v_neto, v_medio);

  if p ? 'mixto' then
    if v_medio2 is null or v_medio2 = v_medio or v_medio2 not in ('efectivo', 'transferencia', 'qr', 'tarjeta') then
      return jsonb_build_object('ok', false, 'motivo', 'datos_invalidos');
    end if;
    v_x := least(greatest(round(coalesce(nullif(p -> 'mixto' ->> 'monto1', '')::numeric, 0)), 0), v_lleno);
    v_b1 := least(v_neto, sin_recargo(v_x, v_medio));
    v_b2 := v_neto - v_b1;
    if v_x <= 0 or v_b2 <= 0 then return jsonb_build_object('ok', false, 'motivo', 'faltan_dos_medios'); end if;
    v_pagos := jsonb_build_array(
      jsonb_build_object('medio', v_medio, 'base', v_b1, 'monto', v_x),
      jsonb_build_object('medio', v_medio2, 'base', v_b2, 'monto', con_recargo(v_b2, v_medio2)));
  elsif p ? 'sena' then
    v_x := least(greatest(round(coalesce(nullif(p -> 'sena' ->> 'abona', '')::numeric, 0)), 0), v_lleno);
    v_b1 := least(v_neto, sin_recargo(v_x, v_medio));
    v_saldo := v_neto - v_b1;
    if v_cliente is null or v_x <= 0 or v_saldo <= 0 then return jsonb_build_object('ok', false, 'motivo', 'sena_incompleta'); end if;
    v_pagos := jsonb_build_array(jsonb_build_object('medio', v_medio, 'base', v_b1, 'monto', v_x));
  else
    v_pagos := jsonb_build_array(jsonb_build_object('medio', v_medio, 'base', v_neto, 'monto', v_lleno));
  end if;

  select sum((x ->> 'monto')::numeric) into v_ahora from jsonb_array_elements(v_pagos) x;

  insert into ventas (id, creada, rol, origen, pedido_id, descuento_pct, subtotal, total, saldo, cliente)
  values (v_id, v_cuando, v_rol, v_origen, v_pedido, v_desc, v_sub, v_ahora + v_saldo, v_saldo, case when v_saldo > 0 then v_cliente end);

  insert into venta_items (venta_id, producto_id, nombre, cantidad, precio, costo_unitario)
  select v_id, pr.id, pr.nombre, x.cantidad, round(pr.precio), costo_unitario(pr.id)
    from (select producto_id, sum(cantidad)::int as cantidad
            from jsonb_to_recordset(p -> 'items') as y(producto_id uuid, cantidad int) group by producto_id) x
    join productos pr on pr.id = x.producto_id;

  update productos pr set stock = greatest(0, pr.stock - x.cantidad)
    from (select producto_id, sum(cantidad)::int as cantidad
            from jsonb_to_recordset(p -> 'items') as y(producto_id uuid, cantidad int) group by producto_id) x
   where pr.id = x.producto_id;

  insert into pagos (venta_id, creado, medio, base, monto, rol)
  select v_id, v_cuando, x ->> 'medio', (x ->> 'base')::numeric, (x ->> 'monto')::numeric, v_rol from jsonb_array_elements(v_pagos) x;

  if v_pedido is not null then update pedidos set estado = 'entregado' where id = v_pedido; end if;

  insert into auditoria (rol, accion, detalle, cat)
  values (v_rol, case when v_saldo > 0 then 'Seña' else 'Venta' end
                 || case when v_offline then ' (sin internet)' else '' end,
          '$ ' || v_ahora::text || case when v_desc > 0 then ' · descuento ' || v_desc::text || '%' else '' end
               || case when v_origen = 'web' then ' · web' else '' end || v_nota || v_faltaron, 'venta');

  return jsonb_build_object('ok', true, 'id', v_id, 'creada', v_cuando, 'total', v_ahora + v_saldo, 'ahora', v_ahora, 'saldo', v_saldo);
end $$;

-- ---------- Cobrar el saldo de una seña (misma cuenta de recargo) ----------
create or replace function cobrar_saldo(p_venta uuid, p_medio text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_rol text := rol_caja();
  v ventas%rowtype;
  v_monto numeric;
begin
  if v_rol is null then raise exception 'Sin permiso' using errcode = '42501'; end if;
  if p_medio not in ('efectivo', 'transferencia', 'qr', 'tarjeta') then return jsonb_build_object('ok', false, 'motivo', 'datos_invalidos'); end if;
  select * into v from ventas where id = p_venta for update;
  if not found or v.saldo <= 0 or v.saldada is not null or v.anulada is not null then
    return jsonb_build_object('ok', false, 'motivo', 'no_hay_saldo');
  end if;
  v_monto := con_recargo(v.saldo, p_medio);
  insert into pagos (venta_id, medio, base, monto, es_saldo, rol) values (v.id, p_medio, v.saldo, v_monto, true, v_rol);
  update ventas set saldada = now() where id = v.id;
  insert into auditoria (rol, accion, detalle, cat) values (v_rol, 'Cobró un saldo', coalesce(v.cliente, '') || ' · $ ' || v_monto::text, 'venta');
  return jsonb_build_object('ok', true, 'monto', v_monto);
end $$;

-- ---------- La plata de la caja siempre en pesos enteros ----------
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'ventas_pesos_enteros') then
    alter table ventas add constraint ventas_pesos_enteros
      check (subtotal = trunc(subtotal) and total = trunc(total) and saldo = trunc(saldo) and descuento_pct = trunc(descuento_pct));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'pagos_pesos_enteros') then
    alter table pagos add constraint pagos_pesos_enteros check (base = trunc(base) and monto = trunc(monto));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'venta_items_pesos_enteros') then
    alter table venta_items add constraint venta_items_pesos_enteros check (precio = trunc(precio));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'compras_pesos_enteros') then
    alter table compras add constraint compras_pesos_enteros check (monto = trunc(monto));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'fondos_pesos_enteros') then
    alter table fondos add constraint fondos_pesos_enteros check (monto = trunc(monto));
  end if;
end $$;

revoke all on function recargo_pct(text), con_recargo(numeric, text), sin_recargo(numeric, text) from public, anon;
grant execute on function recargo_pct(text), con_recargo(numeric, text), sin_recargo(numeric, text) to authenticated;
revoke all on function registrar_venta(jsonb) from public, anon;
revoke all on function cobrar_saldo(uuid, text) from public, anon;
grant execute on function registrar_venta(jsonb), cobrar_saldo(uuid, text) to authenticated;
