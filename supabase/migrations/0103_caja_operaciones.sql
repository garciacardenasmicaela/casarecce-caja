-- =====================================================================
-- CASARECCE CAJA · 0103 · Operaciones
-- Todo lo que mueve plata o stock pasa por estas funciones: la base revisa
-- permisos, stock y precios, y hace todo junto (o nada si algo falla).
-- =====================================================================

-- Recargo de cada medio de pago (tarjeta 10 %)
create or replace function recargo_medio(p_medio text) returns numeric
language sql immutable as $$ select case p_medio when 'tarjeta' then 0.10 else 0 end::numeric $$;

-- Lo que cuesta fabricar 1 unidad de un producto según su receta (0 si no tiene receta)
create or replace function costo_unitario(p_producto uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(round(sum(ri.cantidad * i.costo) / max(r.rinde), 2), 0)
    from recetas r
    join receta_ingredientes ri on ri.receta_id = r.id
    join insumos i on i.id = ri.insumo_id
   where r.producto_id = p_producto;
$$;

-- ---------------------------------------------------------------------
-- VENTA
-- p = { items: [{producto_id, cantidad}], medio, origen ('local'|'web'), pedido_id?,
--       descuento_pct?, pin_dueno? (si el cajero pone descuento),
--       mixto?: {medio2, monto1},  sena?: {cliente, abona} }
-- La base calcula precios, descuento, recargo, pagos y saldo: no confía en la pantalla.
-- ---------------------------------------------------------------------
create or replace function registrar_venta(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_rol text := rol_caja();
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
  v_venta uuid;
  v_creada timestamptz;
begin
  if v_rol is null then raise exception 'Sin permiso' using errcode = '42501'; end if;
  if jsonb_typeof(p -> 'items') is distinct from 'array' or jsonb_array_length(p -> 'items') not between 1 and 60 then
    return jsonb_build_object('ok', false, 'motivo', 'datos_invalidos');
  end if;
  if v_medio not in ('efectivo', 'transferencia', 'qr', 'tarjeta') or v_origen not in ('local', 'web') or v_desc not between 0 and 100 then
    return jsonb_build_object('ok', false, 'motivo', 'datos_invalidos');
  end if;
  if v_desc > 0 and not autoriza_dueno(p ->> 'pin_dueno') then
    return jsonb_build_object('ok', false, 'motivo', 'descuento_sin_autorizacion');
  end if;

  -- 1) Revisar stock (bloqueando los productos para que nadie más los venda a la vez)
  for v_it in
    select x.producto_id, sum(x.cantidad)::int as cantidad
      from jsonb_to_recordset(p -> 'items') as x(producto_id uuid, cantidad int)
     group by x.producto_id order by x.producto_id
  loop
    if v_it.cantidad is null or v_it.cantidad <= 0 then return jsonb_build_object('ok', false, 'motivo', 'datos_invalidos'); end if;
    select * into v_prod from productos where id = v_it.producto_id for update;
    if not found then return jsonb_build_object('ok', false, 'motivo', 'producto_inexistente'); end if;
    if v_prod.stock < v_it.cantidad then
      return jsonb_build_object('ok', false, 'motivo', 'sin_stock', 'producto', v_prod.nombre, 'quedan', v_prod.stock);
    end if;
    v_sub := v_sub + v_prod.precio * v_it.cantidad;
  end loop;

  -- 2) Cuentas (igual que en la pantalla)
  v_neto := v_sub - round(v_sub * v_desc / 100);
  v_lleno := round(v_neto * (1 + recargo_medio(v_medio)));
  if p ? 'mixto' then
    if v_medio2 is null or v_medio2 = v_medio or v_medio2 not in ('efectivo', 'transferencia', 'qr', 'tarjeta') then
      return jsonb_build_object('ok', false, 'motivo', 'datos_invalidos');
    end if;
    v_x := least(greatest(round(coalesce(nullif(p -> 'mixto' ->> 'monto1', '')::numeric, 0)), 0), v_lleno);
    v_b1 := least(v_neto, round(v_x / (1 + recargo_medio(v_medio))));
    v_b2 := v_neto - v_b1;
    if v_x <= 0 or v_b2 <= 0 then return jsonb_build_object('ok', false, 'motivo', 'faltan_dos_medios'); end if;
    v_pagos := jsonb_build_array(
      jsonb_build_object('medio', v_medio, 'base', v_b1, 'monto', v_x),
      jsonb_build_object('medio', v_medio2, 'base', v_b2, 'monto', round(v_b2 * (1 + recargo_medio(v_medio2)))));
  elsif p ? 'sena' then
    v_x := least(greatest(round(coalesce(nullif(p -> 'sena' ->> 'abona', '')::numeric, 0)), 0), v_lleno);
    v_b1 := least(v_neto, round(v_x / (1 + recargo_medio(v_medio))));
    v_saldo := v_neto - v_b1;
    if v_cliente is null or v_x <= 0 or v_saldo <= 0 then return jsonb_build_object('ok', false, 'motivo', 'sena_incompleta'); end if;
    v_pagos := jsonb_build_array(jsonb_build_object('medio', v_medio, 'base', v_b1, 'monto', v_x));
  else
    v_pagos := jsonb_build_array(jsonb_build_object('medio', v_medio, 'base', v_neto, 'monto', v_lleno));
  end if;
  select sum((x ->> 'monto')::numeric) into v_ahora from jsonb_array_elements(v_pagos) x;

  -- 3) Guardar la venta, lo que llevó y cómo pagó; descontar el stock
  insert into ventas (rol, origen, pedido_id, descuento_pct, subtotal, total, saldo, cliente)
  values (v_rol, v_origen, v_pedido, v_desc, v_sub, v_ahora + v_saldo, v_saldo, case when v_saldo > 0 then v_cliente end)
  returning id, creada into v_venta, v_creada;

  insert into venta_items (venta_id, producto_id, nombre, cantidad, precio, costo_unitario)
  select v_venta, pr.id, pr.nombre, x.cantidad, pr.precio, costo_unitario(pr.id)
    from (select producto_id, sum(cantidad)::int as cantidad
            from jsonb_to_recordset(p -> 'items') as y(producto_id uuid, cantidad int) group by producto_id) x
    join productos pr on pr.id = x.producto_id;

  update productos pr set stock = pr.stock - x.cantidad
    from (select producto_id, sum(cantidad)::int as cantidad
            from jsonb_to_recordset(p -> 'items') as y(producto_id uuid, cantidad int) group by producto_id) x
   where pr.id = x.producto_id;

  insert into pagos (venta_id, medio, base, monto, rol)
  select v_venta, x ->> 'medio', (x ->> 'base')::numeric, (x ->> 'monto')::numeric, v_rol from jsonb_array_elements(v_pagos) x;

  if v_pedido is not null then update pedidos set estado = 'entregado' where id = v_pedido; end if;

  insert into auditoria (rol, accion, detalle, cat)
  values (v_rol, case when v_saldo > 0 then 'Seña' else 'Venta' end,
          '$ ' || v_ahora::text || case when v_desc > 0 then ' · descuento ' || v_desc::text || '%' else '' end
               || case when v_origen = 'web' then ' · web' else '' end, 'venta');

  return jsonb_build_object('ok', true, 'id', v_venta, 'creada', v_creada, 'total', v_ahora + v_saldo, 'ahora', v_ahora, 'saldo', v_saldo);
end $$;

-- Cobrar el saldo de una seña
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
  v_monto := round(v.saldo * (1 + recargo_medio(p_medio)));
  insert into pagos (venta_id, medio, base, monto, es_saldo, rol) values (v.id, p_medio, v.saldo, v_monto, true, v_rol);
  update ventas set saldada = now() where id = v.id;
  insert into auditoria (rol, accion, detalle, cat) values (v_rol, 'Cobró un saldo', coalesce(v.cliente, '') || ' · $ ' || v_monto::text, 'venta');
  return jsonb_build_object('ok', true, 'monto', v_monto);
end $$;

-- Anular una venta: la autoriza el dueño. No se puede si el día ya se cerró.
create or replace function anular_venta(p_venta uuid, p_motivo text, p_pin_dueno text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_rol text := rol_caja();
  v ventas%rowtype;
begin
  if v_rol is null then raise exception 'Sin permiso' using errcode = '42501'; end if;
  if not autoriza_dueno(p_pin_dueno) then return jsonb_build_object('ok', false, 'motivo', 'necesita_dueno'); end if;
  select * into v from ventas where id = p_venta for update;
  if not found or v.anulada is not null then return jsonb_build_object('ok', false, 'motivo', 'no_existe'); end if;
  if v.saldada is not null then return jsonb_build_object('ok', false, 'motivo', 'ya_saldada'); end if;
  if exists (select 1 from cierres_dia where dia = dia_ar(v.creada)) then return jsonb_build_object('ok', false, 'motivo', 'dia_cerrado'); end if;

  update ventas set anulada = now(), anulada_rol = v_rol, motivo_anulacion = left(coalesce(p_motivo, ''), 200) where id = v.id;
  update productos pr set stock = least(99999, pr.stock + vi.cantidad)
    from venta_items vi where vi.venta_id = v.id and vi.producto_id = pr.id;
  insert into auditoria (rol, accion, detalle, cat)
  values (v_rol, 'Anulación', '$ ' || v.total::text || ' · ' || coalesce(p_motivo, ''), 'anula');
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------------
-- STOCK (solo el dueño)
-- ---------------------------------------------------------------------
create or replace function solo_dueno() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not es_dueno_caja() then raise exception 'Solo el dueño puede hacer esto' using errcode = '42501'; end if;
end $$;

-- Mercadería nueva: stock + precio que se pagó en total (el costo por unidad lo calcula la base)
create or replace function crear_insumo(p_nombre text, p_unidad text, p_stock numeric, p_precio_total numeric, p_minimo numeric) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  perform solo_dueno();
  insert into insumos (nombre, unidad, stock, costo, minimo)
  values (trim(p_nombre), p_unidad, p_stock,
          case when p_stock > 0 then round(p_precio_total / p_stock, 2) else p_precio_total end, coalesce(p_minimo, 0))
  returning id into v_id;
  if p_stock > 0 then
    insert into compras (insumo_id, nombre, unidad, cantidad, monto) values (v_id, trim(p_nombre), p_unidad, p_stock, round(p_precio_total));
  end if;
  insert into auditoria (rol, accion, detalle, cat) values ('dueno', 'Nueva mercadería', trim(p_nombre), 'stock');
  return v_id;
end $$;

-- Compra de mercadería: suma al stock y recalcula el costo (promedio entre lo que había y lo nuevo)
create or replace function registrar_compra(p_insumo uuid, p_cantidad numeric, p_monto numeric) returns jsonb
language plpgsql security definer set search_path = public as $$
declare i insumos%rowtype; v_costo numeric;
begin
  perform solo_dueno();
  if p_cantidad <= 0 or p_monto < 0 then return jsonb_build_object('ok', false, 'motivo', 'datos_invalidos'); end if;
  select * into i from insumos where id = p_insumo for update;
  if not found then return jsonb_build_object('ok', false, 'motivo', 'no_existe'); end if;
  v_costo := round((i.stock * i.costo + p_monto) / (i.stock + p_cantidad), 2);
  update insumos set stock = stock + p_cantidad, costo = v_costo where id = i.id;
  insert into compras (insumo_id, nombre, unidad, cantidad, monto) values (i.id, i.nombre, i.unidad, p_cantidad, round(p_monto));
  insert into auditoria (rol, accion, detalle, cat)
  values ('dueno', 'Compra de mercadería', i.nombre || ' · ' || p_cantidad::text || ' ' || i.unidad || ' · $ ' || round(p_monto)::text, 'stock');
  return jsonb_build_object('ok', true, 'costo_antes', i.costo, 'costo', v_costo);
end $$;

-- Imprevisto: mercadería que se perdió (se resta del stock)
create or replace function registrar_imprevisto(p_insumo uuid, p_cantidad numeric, p_motivo text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare i insumos%rowtype; v_real numeric;
begin
  perform solo_dueno();
  select * into i from insumos where id = p_insumo for update;
  if not found or p_cantidad <= 0 then return jsonb_build_object('ok', false, 'motivo', 'datos_invalidos'); end if;
  v_real := least(p_cantidad, i.stock);
  if v_real <= 0 then return jsonb_build_object('ok', false, 'motivo', 'sin_stock'); end if;
  update insumos set stock = stock - v_real where id = i.id;
  insert into imprevistos (insumo_id, nombre, unidad, cantidad, costo, motivo)
  values (i.id, i.nombre, i.unidad, v_real, round(v_real * i.costo), left(coalesce(p_motivo, ''), 120));
  insert into auditoria (rol, accion, detalle, cat) values ('dueno', 'Imprevisto', i.nombre || ' · ' || v_real::text || ' ' || i.unidad, 'stock');
  return jsonb_build_object('ok', true, 'cantidad', v_real);
end $$;

-- Dar de baja productos (vencidos, rotos…): se restan y se anotan como pérdida
create or replace function dar_baja(p_producto uuid, p_cantidad int, p_motivo text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare pr productos%rowtype;
begin
  perform solo_dueno();
  select * into pr from productos where id = p_producto for update;
  if not found or p_cantidad <= 0 or p_cantidad > pr.stock then return jsonb_build_object('ok', false, 'motivo', 'datos_invalidos'); end if;
  update productos set stock = stock - p_cantidad where id = pr.id;
  insert into bajas (producto_id, nombre, cantidad, costo, motivo)
  values (pr.id, pr.nombre, p_cantidad, round(p_cantidad * costo_unitario(pr.id)), left(coalesce(p_motivo, ''), 120));
  insert into auditoria (rol, accion, detalle, cat) values ('dueno', 'Dio de baja', p_cantidad::text || ' × ' || pr.nombre, 'stock');
  return jsonb_build_object('ok', true);
end $$;

-- Producción: p = [{receta_id, unidades}]. Si alcanza la mercadería, la descuenta y suma los productos.
create or replace function registrar_produccion(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_faltan jsonb;
  v_costo numeric := 0;
  v_unid int := 0;
  x record;
begin
  perform solo_dueno();
  if jsonb_typeof(p) is distinct from 'array' or jsonb_array_length(p) = 0 then return jsonb_build_object('ok', false, 'motivo', 'datos_invalidos'); end if;

  create temp table _plan on commit drop as
    select r.id as receta_id, r.producto_id, r.rinde, sum(y.unidades)::int as unidades
      from jsonb_to_recordset(p) as y(receta_id uuid, unidades int)
      join recetas r on r.id = y.receta_id
     where y.unidades > 0
     group by r.id, r.producto_id, r.rinde;
  if not exists (select 1 from _plan) then return jsonb_build_object('ok', false, 'motivo', 'datos_invalidos'); end if;

  create temp table _necesita on commit drop as
    select ri.insumo_id, sum(ri.cantidad * pl.unidades / pl.rinde) as cantidad
      from _plan pl join receta_ingredientes ri on ri.receta_id = pl.receta_id
     group by ri.insumo_id;

  perform 1 from insumos where id in (select insumo_id from _necesita) order by id for update;
  select jsonb_agg(jsonb_build_object('nombre', i.nombre, 'unidad', i.unidad, 'falta', round(n.cantidad - i.stock, 3)))
    into v_faltan
    from _necesita n join insumos i on i.id = n.insumo_id where i.stock + 0.0005 < n.cantidad;
  if v_faltan is not null then return jsonb_build_object('ok', false, 'motivo', 'no_alcanza', 'faltan', v_faltan); end if;

  update insumos i set stock = greatest(0, i.stock - n.cantidad) from _necesita n where i.id = n.insumo_id;
  for x in select pl.*, pr.nombre from _plan pl join productos pr on pr.id = pl.producto_id loop
    update productos set stock = least(99999, stock + x.unidades) where id = x.producto_id;
    insert into producciones (receta_id, producto_id, nombre, unidades, costo)
    values (x.receta_id, x.producto_id, x.nombre, x.unidades, round(costo_unitario(x.producto_id) * x.unidades));
    v_costo := v_costo + round(costo_unitario(x.producto_id) * x.unidades);
    v_unid := v_unid + x.unidades;
  end loop;
  insert into auditoria (rol, accion, detalle, cat) values ('dueno', 'Producción', v_unid::text || ' unidades · $ ' || v_costo::text, 'stock');
  return jsonb_build_object('ok', true, 'unidades', v_unid, 'costo', v_costo);
end $$;

-- Receta nueva o editada (con su producto). p = {receta_id?, nombre, precio, unidad, rinde, ing: [{insumo_id, cantidad}]}
create or replace function guardar_receta(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_receta uuid := nullif(p ->> 'receta_id', '')::uuid;
  v_prod uuid;
  v_nombre text := trim(coalesce(p ->> 'nombre', ''));
  v_precio numeric := (p ->> 'precio')::numeric;
  v_rinde int := (p ->> 'rinde')::int;
  v_unidad text := coalesce(nullif(trim(p ->> 'unidad'), ''), 'unidad');
begin
  perform solo_dueno();
  if v_nombre = '' or v_precio <= 0 or v_rinde <= 0 or jsonb_array_length(coalesce(p -> 'ing', '[]')) = 0 then
    raise exception 'Faltan datos de la receta';
  end if;
  if v_receta is null then
    insert into productos (categoria, nombre, precio, stock, unidad) values ('pastas', v_nombre, v_precio, 0, v_unidad) returning id into v_prod;
    insert into recetas (producto_id, rinde) values (v_prod, v_rinde) returning id into v_receta;
  else
    select producto_id into v_prod from recetas where id = v_receta;
    update productos set nombre = v_nombre, precio = v_precio, unidad = v_unidad where id = v_prod;
    update recetas set rinde = v_rinde where id = v_receta;
    delete from receta_ingredientes where receta_id = v_receta;
  end if;
  insert into receta_ingredientes (receta_id, insumo_id, cantidad)
  select v_receta, x.insumo_id, x.cantidad from jsonb_to_recordset(p -> 'ing') as x(insumo_id uuid, cantidad numeric) where x.cantidad > 0;
  insert into auditoria (rol, accion, detalle, cat)
  values ('dueno', case when p ? 'receta_id' then 'Editó una receta' else 'Nueva receta' end, v_nombre, 'precio');
  return v_receta;
end $$;

-- ---------- Permisos de las funciones ----------
revoke all on function recargo_medio(text) from public, anon;
revoke all on function costo_unitario(uuid) from public, anon, authenticated;
revoke all on function registrar_venta(jsonb) from public, anon;
revoke all on function cobrar_saldo(uuid, text) from public, anon;
revoke all on function anular_venta(uuid, text, text) from public, anon;
revoke all on function solo_dueno() from public, anon, authenticated;
revoke all on function crear_insumo(text, text, numeric, numeric, numeric) from public, anon;
revoke all on function registrar_compra(uuid, numeric, numeric) from public, anon;
revoke all on function registrar_imprevisto(uuid, numeric, text) from public, anon;
revoke all on function dar_baja(uuid, int, text) from public, anon;
revoke all on function registrar_produccion(jsonb) from public, anon;
revoke all on function guardar_receta(jsonb) from public, anon;
grant execute on function recargo_medio(text), registrar_venta(jsonb), cobrar_saldo(uuid, text), anular_venta(uuid, text, text),
  crear_insumo(text, text, numeric, numeric, numeric), registrar_compra(uuid, numeric, numeric), registrar_imprevisto(uuid, numeric, text),
  dar_baja(uuid, int, text), registrar_produccion(jsonb), guardar_receta(jsonb) to authenticated;
-- costo_unitario lo usa solo la base (el cajero no ve costos)
