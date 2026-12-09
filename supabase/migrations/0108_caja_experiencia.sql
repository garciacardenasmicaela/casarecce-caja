-- =====================================================================
-- CASARECCE CAJA · 0108 · Experiencia de uso
--   1) Deshacer una venta recién cobrada (sin pedir la clave del dueño).
--   2) Vencimientos: cuántos días dura cada producto y qué está por vencer.
--   3) Carga inicial guiada: borrar los datos de ejemplo y marcar la carga como terminada.
--   4) Resumen diario por WhatsApp al dueño (CallMeBot, todas las noches a las 21:00).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1) DESHACER
-- La misma persona que cobró puede deshacer la venta en los primeros 60 segundos.
-- Después, se anula como siempre (con la clave del dueño si es el cajero).
-- ---------------------------------------------------------------------
create or replace function deshacer_venta(p_venta uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_rol text := rol_caja();
  v ventas%rowtype;
begin
  if v_rol is null then raise exception 'Sin permiso' using errcode = '42501'; end if;
  select * into v from ventas where id = p_venta for update;
  if not found or v.anulada is not null then return jsonb_build_object('ok', false, 'motivo', 'no_existe'); end if;
  if v.rol <> v_rol or now() - v.creada > interval '60 seconds' or v.saldada is not null then
    return jsonb_build_object('ok', false, 'motivo', 'ya_no_se_puede_deshacer');
  end if;
  update ventas set anulada = now(), anulada_rol = v_rol, motivo_anulacion = 'Deshecha al momento' where id = v.id;
  update productos pr set stock = least(99999, pr.stock + vi.cantidad)
    from venta_items vi where vi.venta_id = v.id and vi.producto_id = pr.id;
  insert into auditoria (rol, accion, detalle, cat) values (v_rol, 'Deshizo una venta', '$ ' || v.total::text, 'anula');
  return jsonb_build_object('ok', true);
end $$;
revoke all on function deshacer_venta(uuid) from public, anon;
grant execute on function deshacer_venta(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 2) VENCIMIENTOS
-- productos.dias_vencimiento: cuántos días dura desde que se fabrica (vacío = no se controla).
-- Para saber de qué tanda es lo que queda, se supone que se vende primero lo más viejo:
-- el stock actual son las últimas tandas fabricadas.
-- ---------------------------------------------------------------------
alter table productos add column if not exists dias_vencimiento int check (dias_vencimiento is null or dias_vencimiento between 1 and 3650);

create or replace function vencimientos(p_dias int) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  p record;
  t record;
  v_falta int;
  v_lista jsonb := '[]'::jsonb;
  v_vence date;
begin
  for p in select id, nombre, stock, dias_vencimiento from productos where dias_vencimiento is not null and stock > 0 order by nombre loop
    v_falta := p.stock;
    for t in select dia_ar(creada) as dia, sum(unidades)::int as unidades from producciones
              where producto_id = p.id group by 1 order by 1 desc loop
      exit when v_falta <= 0;
      v_vence := t.dia + p.dias_vencimiento;
      if v_vence - dia_ar(now()) <= p_dias then
        v_lista := v_lista || jsonb_build_object(
          'producto_id', p.id, 'nombre', p.nombre, 'unidades', least(v_falta, t.unidades),
          'fabricado', t.dia, 'vence', v_vence, 'dias', v_vence - dia_ar(now()));
      end if;
      v_falta := v_falta - t.unidades;
    end loop;
  end loop;
  return (select coalesce(jsonb_agg(x order by (x ->> 'dias')::int, x ->> 'nombre'), '[]'::jsonb) from jsonb_array_elements(v_lista) x);
end $$;
revoke all on function vencimientos(int) from public, anon, authenticated;

-- Lo que está vencido o vence en los próximos p_dias días (para Inicio y Stock)
create or replace function por_vencer(p_dias int default 2) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if rol_caja() is null then raise exception 'Sin permiso' using errcode = '42501'; end if;
  return vencimientos(p_dias);
end $$;
revoke all on function por_vencer(int) from public, anon;
grant execute on function por_vencer(int) to authenticated;

-- ---------------------------------------------------------------------
-- 3) CARGA INICIAL GUIADA
-- ---------------------------------------------------------------------
alter table caja_config add column if not exists carga_inicial_lista boolean not null default false;

-- Borra la mercadería y las recetas de ejemplo (supabase/ejemplo). Solo lo que nunca se usó:
-- una mercadería con compras o imprevistos, o una receta con producciones, se deja.
create or replace function borrar_datos_ejemplo() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_nombres text[] := array['Harina 0000', 'Sémola', 'Huevos', 'Ricota', 'Espinaca', 'Nueces', 'Carne de ternera', 'Muzzarella',
    'Albahaca fresca', 'Tomate triturado', 'Aceite de oliva', 'Azúcar', 'Manteca', 'Dulce de leche repostero', 'Chocolate semiamargo',
    'Frutos rojos', 'Crema de leche', 'Jamón cocido', 'Limón'];
  v_recetas int;
  v_insumos int;
begin
  perform solo_dueno();
  -- Recetas que solo usan mercadería de ejemplo y nunca se fabricaron
  with borrar as (
    select r.id from recetas r
     where not exists (select 1 from producciones pr where pr.receta_id = r.id)
       and not exists (select 1 from receta_ingredientes ri join insumos i on i.id = ri.insumo_id
                        where ri.receta_id = r.id and not (i.nombre = any (v_nombres)))
  )
  delete from recetas where id in (select id from borrar);
  get diagnostics v_recetas = row_count;
  -- Mercadería de ejemplo que nunca se compró ni se perdió y que ya no está en ninguna receta
  delete from insumos i
   where i.nombre = any (v_nombres)
     and not exists (select 1 from compras c where c.insumo_id = i.id)
     and not exists (select 1 from imprevistos x where x.insumo_id = i.id)
     and not exists (select 1 from receta_ingredientes ri where ri.insumo_id = i.id);
  get diagnostics v_insumos = row_count;
  insert into auditoria (rol, accion, detalle, cat)
  values ('dueno', 'Borró los datos de ejemplo', v_recetas || ' recetas · ' || v_insumos || ' mercaderías', 'stock');
  return jsonb_build_object('ok', true, 'recetas', v_recetas, 'insumos', v_insumos);
end $$;
revoke all on function borrar_datos_ejemplo() from public, anon;
grant execute on function borrar_datos_ejemplo() to authenticated;

-- ---------------------------------------------------------------------
-- 4) RESUMEN DIARIO POR WHATSAPP
-- La clave de CallMeBot se guarda en una tabla que nadie puede leer desde la app:
-- solo la usan las funciones de acá abajo.
-- ---------------------------------------------------------------------
create extension if not exists pg_net;

create table if not exists caja_whatsapp (
  id int primary key default 1 check (id = 1),
  numero text,                 -- con código de país, sin + ni espacios. Ej: 5493815550000
  apikey text,                 -- la que manda CallMeBot al activar
  activo boolean not null default false,
  ultimo_envio timestamptz,
  ultimo_pedido bigint         -- id del pedido en pg_net (para ver si salió bien)
);
insert into caja_whatsapp (id) values (1) on conflict do nothing;
alter table caja_whatsapp enable row level security;   -- sin políticas: nadie la lee directo
revoke all on caja_whatsapp from anon, authenticated;

-- Pasa un número de Argentina a formato internacional (3815550000 → 5493815550000)
create or replace function numero_wa(p text) returns text
language sql immutable as $$
  select case
    when d is null or d = '' then null
    when d like '549%' then d
    when d like '54%' then '549' || substr(d, 3)
    else '549' || regexp_replace(d, '^0', '')
  end
  from (select regexp_replace(coalesce(p, ''), '\D', '', 'g') as d) x
$$;

-- Lo que ve el dueño en "Más" (sin la clave)
create or replace function whatsapp_config() returns jsonb
language plpgsql stable security definer set search_path = public, net as $$
declare w caja_whatsapp%rowtype; v_estado text;
begin
  perform solo_dueno();
  select * into w from caja_whatsapp where id = 1;
  if w.ultimo_pedido is not null then
    select case when r.status_code between 200 and 299 then 'ok'
                when r.status_code is not null then 'error ' || r.status_code || ': ' || left(coalesce(r.content, ''), 120)
                else coalesce(r.error_msg, 'enviando') end
      into v_estado from net._http_response r where r.id = w.ultimo_pedido;
  end if;
  return jsonb_build_object('numero', w.numero, 'activo', w.activo, 'tiene_clave', w.apikey is not null and w.apikey <> '',
                            'ultimo_envio', w.ultimo_envio, 'estado', coalesce(v_estado, case when w.ultimo_pedido is null then null else 'enviando' end));
end $$;

-- Guardar número, clave (vacía = dejar la que estaba) y si se manda todos los días
create or replace function guardar_whatsapp(p_numero text, p_apikey text, p_activo boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform solo_dueno();
  if numero_wa(p_numero) is null or length(numero_wa(p_numero)) not between 12 and 15 then
    return jsonb_build_object('ok', false, 'motivo', 'numero_invalido');
  end if;
  update caja_whatsapp set numero = numero_wa(p_numero),
         apikey = coalesce(nullif(trim(p_apikey), ''), apikey),
         activo = p_activo
   where id = 1;
  insert into auditoria (rol, accion, detalle, cat) values ('dueno', 'Configuró el resumen por WhatsApp', case when p_activo then 'activado' else 'desactivado' end, 'otro');
  return jsonb_build_object('ok', true);
end $$;

-- $ 12.345 (con punto de miles, como en Argentina)
create or replace function pesos_txt(n numeric) returns text
language sql immutable as $$
  select case when n < 0 then '-' else '' end || '$ ' || replace(to_char(abs(round(n)), 'FM999G999G999G990'), ',', '.')
$$;

-- El texto del resumen de un día
create or replace function texto_resumen(p_dia date) returns text
language plpgsql stable security definer set search_path = public as $$
declare
  t jsonb := totales_periodo(p_dia, p_dia + 1);
  v_falta text;
  v_vence text;
begin
  select string_agg('• ' || nombre, E'\n' order by nombre) into v_falta from (select nombre from insumos where stock <= minimo order by nombre limit 8) x;
  select string_agg('• ' || (x ->> 'unidades') || ' ' || (x ->> 'nombre') || ' (vence ' || to_char((x ->> 'vence')::date, 'DD/MM') || ')', E'\n')
    into v_vence from jsonb_array_elements(vencimientos(1)) x;
  return '*Casarecce · ' || to_char(p_dia, 'DD/MM/YYYY') || '*' || E'\n'
    || 'Vendiste: ' || pesos_txt((t ->> 'ventas')::numeric) || ' (' || (t ->> 'nVentas') || case when (t ->> 'nVentas') = '1' then ' venta)' else ' ventas)' end || E'\n'
    || 'Ganancia: ' || pesos_txt((t ->> 'ganancia')::numeric) || E'\n'
    || 'Gastaste en mercadería: ' || pesos_txt((t ->> 'compras')::numeric)
    || case when v_falta is not null then E'\n\n' || '*Falta comprar:*' || E'\n' || v_falta else '' end
    || case when v_vence is not null then E'\n\n' || '*Por vencer:*' || E'\n' || v_vence else '' end;
end $$;

-- Manda el resumen. p_prueba = true lo manda aunque no esté activado (botón "Probar").
create or replace function enviar_resumen_whatsapp(p_prueba boolean default false) returns jsonb
language plpgsql security definer set search_path = public, net as $$
declare
  w caja_whatsapp%rowtype;
  v_texto text;
  v_pedido bigint;
begin
  if auth.uid() is not null then perform solo_dueno(); end if;
  select * into w from caja_whatsapp where id = 1;
  if w.numero is null or coalesce(w.apikey, '') = '' then return jsonb_build_object('ok', false, 'motivo', 'falta_configurar'); end if;
  if not p_prueba and not w.activo then return jsonb_build_object('ok', false, 'motivo', 'desactivado'); end if;
  v_texto := case when p_prueba then '_(Mensaje de prueba)_' || E'\n' else '' end || texto_resumen(dia_ar(now()));
  select net.http_get(
    url := 'https://api.callmebot.com/whatsapp.php',
    params := jsonb_build_object('phone', '+' || w.numero, 'text', v_texto, 'apikey', w.apikey)
  ) into v_pedido;
  update caja_whatsapp set ultimo_envio = now(), ultimo_pedido = v_pedido where id = 1;
  return jsonb_build_object('ok', true, 'pedido', v_pedido);
end $$;

revoke all on function pesos_txt(numeric), numero_wa(text), whatsapp_config(), guardar_whatsapp(text, text, boolean), texto_resumen(date),
  enviar_resumen_whatsapp(boolean) from public, anon;
revoke all on function texto_resumen(date) from authenticated;
grant execute on function whatsapp_config(), guardar_whatsapp(text, text, boolean), enviar_resumen_whatsapp(boolean) to authenticated;

-- Todas las noches a las 21:00 de Tucumán (00:00 UTC)
select cron.unschedule('caja-resumen-whatsapp') where exists (select 1 from cron.job where jobname = 'caja-resumen-whatsapp');
select cron.schedule('caja-resumen-whatsapp', '0 0 * * *', $$ select public.enviar_resumen_whatsapp(false); $$);
