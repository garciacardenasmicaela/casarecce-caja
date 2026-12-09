-- 0111: preparaciones propias (masa, salsa fileto…) y productos que todavía no se muestran en la web.
--  * Una receta hace un producto para vender o una "preparación propia" que se guarda como mercadería.
--  * Al producir, si una preparación no alcanza, se prepara en el momento con su receta.
--  * El costo de una preparación sale de su receta (con los precios actuales de lo que lleva).
--  * Los productos con en_web = false no aparecen en la web (por ejemplo, mientras no tienen precio).

-- ---------- Productos: mostrar o no en la web ----------
alter table productos add column if not exists en_web boolean not null default true;
alter table productos drop constraint if exists productos_precio_check;
alter table productos drop constraint if exists productos_precio_web;
alter table productos add constraint productos_precio_web check (precio >= 0 and (precio > 0 or not en_web));
drop policy if exists "public read productos" on productos;
create policy "public read productos" on productos for select using (en_web or es_admin() or rol_caja() is not null);

-- ---------- Recetas de preparaciones propias ----------
alter table recetas alter column producto_id drop not null;
alter table recetas add column if not exists insumo_id uuid unique references insumos(id) on delete cascade;
alter table recetas alter column rinde type numeric(12,3);
alter table recetas drop constraint if exists recetas_hace_algo;
alter table recetas add constraint recetas_hace_algo check ((producto_id is null) <> (insumo_id is null));

alter table producciones alter column unidades type numeric(12,3);
alter table producciones add column if not exists insumo_id uuid references insumos(id) on delete set null;

-- ---------- Costos (las preparaciones, según su receta) ----------
create or replace function costo_insumo(p_insumo uuid, p_nivel int default 0) returns numeric
language plpgsql stable security definer set search_path = public as $$
declare v_rec uuid;
begin
  if p_nivel < 6 then select id into v_rec from recetas where insumo_id = p_insumo; end if;
  if v_rec is not null then return costo_receta(v_rec, p_nivel + 1); end if;
  return coalesce((select costo from insumos where id = p_insumo), 0);
end $$;

-- Costo de 1 unidad (o 1 kg / l) de lo que hace la receta
create or replace function costo_receta(p_receta uuid, p_nivel int default 0) returns numeric
language plpgsql stable security definer set search_path = public as $$
declare v numeric;
begin
  select coalesce(sum(ri.cantidad * costo_insumo(ri.insumo_id, p_nivel)) / max(r.rinde), 0) into v
    from recetas r join receta_ingredientes ri on ri.receta_id = r.id where r.id = p_receta;
  return coalesce(v, 0);
end $$;

create or replace function costo_unitario(p_producto uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(round(costo_receta((select id from recetas where producto_id = p_producto)), 2), 0);
$$;

-- ---------- Producción ----------
-- Anota qué se usa del stock y qué preparaciones hay que hacer en el momento (usa las tablas _uso y _hacer)
create or replace function plan_pedir(p_insumo uuid, p_cant numeric, p_nivel int) returns void
language plpgsql security definer set search_path = public as $$
declare
  r recetas%rowtype;
  v_usa numeric;
  v_falta numeric;
  x record;
begin
  if p_nivel < 6 then select * into r from recetas where insumo_id = p_insumo; end if;
  if r.id is null then
    insert into _uso values (p_insumo, p_cant);
    return;
  end if;
  select greatest(0, least(p_cant, i.stock - coalesce((select sum(cantidad) from _uso where insumo_id = p_insumo), 0)))
    into v_usa from insumos i where i.id = p_insumo;
  if v_usa > 0 then insert into _uso values (p_insumo, v_usa); end if;
  v_falta := p_cant - coalesce(v_usa, 0);
  if v_falta > 0.0000001 then
    insert into _hacer values (r.id, v_falta, false);
    for x in select insumo_id, cantidad from receta_ingredientes where receta_id = r.id loop
      perform plan_pedir(x.insumo_id, x.cantidad * v_falta / r.rinde, p_nivel + 1);
    end loop;
  end if;
end $$;

create or replace function registrar_produccion(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_faltan jsonb;
  v_costo numeric := 0;
  v_unid numeric := 0;
  v_c numeric;
  x record;
  ing record;
begin
  perform solo_dueno();
  if jsonb_typeof(p) is distinct from 'array' or jsonb_array_length(p) = 0 then return jsonb_build_object('ok', false, 'motivo', 'datos_invalidos'); end if;

  create temp table _plan on commit drop as
    select r.id as receta_id, r.producto_id, r.insumo_id, r.rinde, sum(y.unidades) as unidades
      from jsonb_to_recordset(p) as y(receta_id uuid, unidades numeric)
      join recetas r on r.id = y.receta_id
     where y.unidades > 0
     group by r.id, r.producto_id, r.insumo_id, r.rinde;
  if not exists (select 1 from _plan) then return jsonb_build_object('ok', false, 'motivo', 'datos_invalidos'); end if;
  -- Los productos van por unidad entera
  if exists (select 1 from _plan where producto_id is not null and unidades <> round(unidades)) then
    return jsonb_build_object('ok', false, 'motivo', 'datos_invalidos');
  end if;

  create temp table _uso (insumo_id uuid, cantidad numeric) on commit drop;
  create temp table _hacer (receta_id uuid, cantidad numeric, directa boolean) on commit drop;
  perform 1 from insumos order by id for update;
  for x in select * from _plan loop
    if x.insumo_id is not null then insert into _hacer values (x.receta_id, x.unidades, true); end if;
    for ing in select insumo_id, cantidad from receta_ingredientes where receta_id = x.receta_id loop
      perform plan_pedir(ing.insumo_id, ing.cantidad * x.unidades / x.rinde, 1);
    end loop;
  end loop;

  select jsonb_agg(jsonb_build_object('nombre', i.nombre, 'unidad', i.unidad, 'falta', round(n.cantidad - i.stock, 3)))
    into v_faltan
    from (select insumo_id, sum(cantidad) as cantidad from _uso group by insumo_id) n
    join insumos i on i.id = n.insumo_id where i.stock + 0.0005 < n.cantidad;
  if v_faltan is not null then return jsonb_build_object('ok', false, 'motivo', 'no_alcanza', 'faltan', v_faltan); end if;

  -- Costos con los precios de antes de mover el stock
  create temp table _costos on commit drop as
    select receta_id, costo_receta(receta_id) as unitario from (select receta_id from _plan union select receta_id from _hacer) z;

  update insumos i set stock = greatest(0, i.stock - n.cantidad)
    from (select insumo_id, sum(cantidad) as cantidad from _uso group by insumo_id) n where i.id = n.insumo_id;

  -- Preparaciones (las pedidas y las que se hicieron en el momento)
  for x in select h.receta_id, r.insumo_id, i.nombre, sum(h.cantidad) as cantidad, bool_or(h.directa) as directa,
                  sum(case when h.directa then h.cantidad else 0 end) as suma
             from _hacer h join recetas r on r.id = h.receta_id join insumos i on i.id = r.insumo_id
            group by h.receta_id, r.insumo_id, i.nombre loop
    select unitario into v_c from _costos where receta_id = x.receta_id;
    if x.suma > 0 then
      -- Lo que se pidió fabricar queda en stock, con el costo promedio
      update insumos set costo = round(case when stock + x.suma > 0 then (stock * costo + x.suma * v_c) / (stock + x.suma) else v_c end, 2),
                         stock = stock + x.suma
       where id = x.insumo_id;
      v_costo := v_costo + round(v_c * x.suma);
    end if;
    insert into producciones (receta_id, insumo_id, nombre, unidades, costo)
    values (x.receta_id, x.insumo_id, x.nombre, round(x.cantidad, 3), round(v_c * x.cantidad));
  end loop;

  -- Productos
  for x in select pl.*, pr.nombre from _plan pl join productos pr on pr.id = pl.producto_id loop
    select unitario into v_c from _costos where receta_id = x.receta_id;
    update productos set stock = least(99999, stock + x.unidades::int) where id = x.producto_id;
    insert into producciones (receta_id, producto_id, nombre, unidades, costo)
    values (x.receta_id, x.producto_id, x.nombre, x.unidades, round(v_c * x.unidades));
    v_costo := v_costo + round(v_c * x.unidades);
    v_unid := v_unid + x.unidades;
  end loop;

  insert into auditoria (rol, accion, detalle, cat)
  values ('dueno', 'Producción', v_unid::text || ' unidades · $ ' || to_char(v_costo, 'FM999G999G999'), 'stock');
  return jsonb_build_object('ok', true, 'unidades', v_unid, 'costo', v_costo,
    'preparado', (select coalesce(jsonb_agg(jsonb_build_object('nombre', i.nombre, 'unidad', i.unidad, 'cantidad', round(z.c, 3))), '[]'::jsonb)
                    from (select r.insumo_id, sum(h.cantidad) c from _hacer h join recetas r on r.id = h.receta_id where not h.directa group by 1) z
                    join insumos i on i.id = z.insumo_id));
end $$;

revoke all on function plan_pedir(uuid, numeric, int) from public, anon, authenticated;
revoke all on function costo_insumo(uuid, int) from public, anon;
revoke all on function costo_receta(uuid, int) from public, anon;

-- ---------- Guardar recetas (también preparaciones) ----------
-- p: {receta_id?, tipo: 'producto' | 'preparacion', nombre, precio, unidad, rinde, en_web?, ing: [{insumo_id, cantidad}]}
create or replace function guardar_receta(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_receta uuid := nullif(p ->> 'receta_id', '')::uuid;
  v_prep boolean := coalesce(p ->> 'tipo', 'producto') = 'preparacion';
  v_prod uuid;
  v_ins uuid;
  v_nombre text := trim(coalesce(p ->> 'nombre', ''));
  v_precio numeric := coalesce(nullif(p ->> 'precio', '')::numeric, 0);
  v_rinde numeric := (p ->> 'rinde')::numeric;
  v_unidad text := coalesce(nullif(trim(p ->> 'unidad'), ''), case when v_prep then 'kg' else 'unidad' end);
  v_web boolean := coalesce((p ->> 'en_web')::boolean, v_precio > 0);
begin
  perform solo_dueno();
  if v_nombre = '' or v_rinde is null or v_rinde <= 0 or v_precio < 0 or jsonb_array_length(coalesce(p -> 'ing', '[]')) = 0
     or (not v_prep and v_rinde <> round(v_rinde)) or (v_prep and v_unidad not in ('kg', 'l', 'u')) then
    raise exception 'Faltan datos de la receta';
  end if;
  if v_precio <= 0 then v_web := false; end if;
  if v_receta is null then
    if v_prep then
      select id into v_ins from insumos where lower(nombre) = lower(v_nombre) and not exists (select 1 from recetas where insumo_id = insumos.id);
      if v_ins is null then
        insert into insumos (nombre, unidad, stock, costo, minimo) values (v_nombre, v_unidad, 0, 0, 0) returning id into v_ins;
      end if;
      insert into recetas (insumo_id, rinde) values (v_ins, v_rinde) returning id into v_receta;
    else
      insert into productos (categoria, nombre, precio, stock, unidad, en_web)
      values (coalesce(nullif(p ->> 'categoria', ''), 'pastas'), v_nombre, v_precio, 0, v_unidad, v_web) returning id into v_prod;
      insert into recetas (producto_id, rinde) values (v_prod, v_rinde) returning id into v_receta;
    end if;
  else
    select producto_id, insumo_id into v_prod, v_ins from recetas where id = v_receta;
    if v_ins is not null then
      update insumos set nombre = v_nombre, unidad = v_unidad where id = v_ins;
    else
      update productos set nombre = v_nombre, precio = v_precio, unidad = v_unidad,
                           en_web = case when v_precio <= 0 then false when p ? 'en_web' then v_web else en_web end
       where id = v_prod;
    end if;
    update recetas set rinde = v_rinde where id = v_receta;
    delete from receta_ingredientes where receta_id = v_receta;
  end if;
  insert into receta_ingredientes (receta_id, insumo_id, cantidad)
  select v_receta, x.insumo_id, sum(x.cantidad) from jsonb_to_recordset(p -> 'ing') as x(insumo_id uuid, cantidad numeric)
   where x.cantidad > 0 and x.insumo_id is distinct from v_ins group by x.insumo_id;
  insert into auditoria (rol, accion, detalle, cat)
  values ('dueno', case when p ? 'receta_id' then 'Editó una receta' else 'Nueva receta' end, v_nombre, 'precio');
  return v_receta;
end $$;

-- ---------- Ventas: no se vende un producto sin precio ----------
CREATE OR REPLACE FUNCTION public.registrar_venta(p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
    if v_prod.precio <= 0 then return jsonb_build_object('ok', false, 'motivo', 'sin_precio', 'producto', v_prod.nombre); end if;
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
end $function$;

-- ---------- Cierres: las preparaciones no se suman como producción ----------
CREATE OR REPLACE FUNCTION public.totales_periodo(p_desde date, p_hasta date)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with
  v as (select * from ventas where dia_ar(creada) >= p_desde and dia_ar(creada) < p_hasta and anulada is null),
  pg as (select pa.* from pagos pa join ventas ve on ve.id = pa.venta_id
          where dia_ar(pa.creado) >= p_desde and dia_ar(pa.creado) < p_hasta and ve.anulada is null),
  extra as (select coalesce(sum(monto - base), 0) as m from pg where es_saldo),          -- recargo cobrado en saldos
  costo as (select coalesce(sum(vi.cantidad * vi.costo_unitario), 0) as c from venta_items vi join v on v.id = vi.venta_id),
  prod as (select coalesce(sum(costo), 0) as c, coalesce(sum(unidades), 0) as u, count(*) as n
             from producciones where dia_ar(creada) >= p_desde and dia_ar(creada) < p_hasta and insumo_id is null),
  comp as (select coalesce(sum(monto), 0) as m, count(*) as n from compras where dia_ar(creada) >= p_desde and dia_ar(creada) < p_hasta),
  perd as (select coalesce(sum(costo), 0) as c, count(*) as n from (
             select costo from imprevistos where dia_ar(creada) >= p_desde and dia_ar(creada) < p_hasta
             union all select costo from bajas where dia_ar(creada) >= p_desde and dia_ar(creada) < p_hasta) x),
  medios as (select jsonb_object_agg(m.medio, jsonb_build_object(
               'n', (select count(distinct venta_id) from pg where pg.medio = m.medio),
               'm', (select coalesce(sum(monto), 0) from pg where pg.medio = m.medio))) as j
               from (values ('efectivo'), ('transferencia'), ('qr'), ('tarjeta')) as m(medio))
  select jsonb_build_object(
    'ventas', (select coalesce(sum(total), 0) from v) + (select m from extra),
    'nVentas', (select count(*) from v),
    'web', (select coalesce(sum(total), 0) from v where origen = 'web'),
    'pendiente', (select coalesce(sum(saldo), 0) from v where saldo > 0 and saldada is null),
    'costoVendido', (select c from costo),
    'produccion', (select c from prod),
    'unidadesProd', (select u from prod),
    'compras', (select m from comp),
    'imprevistos', (select c from perd),
    'ganancia', (select coalesce(sum(total), 0) from v) + (select m from extra) - (select c from costo) - (select c from perd),
    'porMedio', (select j from medios),
    'retiros', (select coalesce(sum(monto), 0) from retiros where dia_ar(creada) >= p_desde and dia_ar(creada) < p_hasta and anulado is null),
    'nMov', (select count(*) from v) + (select n from prod) + (select n from comp) + (select n from perd)
  );
$function$;
