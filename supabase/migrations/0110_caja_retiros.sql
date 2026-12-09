-- 0110: retiros de efectivo (por ejemplo, al terminar el turno de la mañana).
-- El arqueo y el cierre del día descuentan lo retirado del efectivo que debería haber.

create table if not exists retiros (
  id uuid primary key default gen_random_uuid(),
  creada timestamptz not null default now(),
  monto numeric(12,2) not null check (monto > 0 and monto <= 100000000 and monto = round(monto)),
  motivo text not null default '' check (length(motivo) <= 120),
  rol text not null check (rol in ('dueno', 'cajero')),
  anulado timestamptz
);
create index if not exists retiros_creada on retiros (creada);
alter table retiros enable row level security;
drop policy if exists "caja lee retiros" on retiros;
create policy "caja lee retiros" on retiros for select to authenticated using (rol_caja() is not null);
revoke insert, update, delete on retiros from anon, authenticated;

-- Anotar un retiro. Si está el cajero, lo autoriza el dueño con su clave.
create or replace function registrar_retiro(p_monto numeric, p_motivo text default '', p_pin_dueno text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_rol text := rol_caja();
  v_id uuid;
  v_motivo text := left(trim(coalesce(p_motivo, '')), 120);
begin
  if v_rol is null then raise exception 'Sin permiso' using errcode = '42501'; end if;
  if not autoriza_dueno(p_pin_dueno) then return jsonb_build_object('ok', false, 'motivo', 'necesita_dueno'); end if;
  if p_monto is null or p_monto <= 0 or p_monto <> round(p_monto) or p_monto > 100000000 then
    return jsonb_build_object('ok', false, 'motivo', 'datos_invalidos');
  end if;
  insert into retiros (monto, motivo, rol) values (p_monto, v_motivo, v_rol) returning id into v_id;
  insert into auditoria (rol, accion, detalle, cat)
  values (v_rol, 'Retiro de efectivo', '$ ' || to_char(p_monto, 'FM999G999G999') || case when v_motivo <> '' then ' · ' || v_motivo else '' end, 'venta');
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

-- Anular un retiro mal anotado (mismo día, antes del cierre).
create or replace function anular_retiro(p_id uuid, p_pin_dueno text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_rol text := rol_caja();
  r retiros%rowtype;
begin
  if v_rol is null then raise exception 'Sin permiso' using errcode = '42501'; end if;
  if not autoriza_dueno(p_pin_dueno) then return jsonb_build_object('ok', false, 'motivo', 'necesita_dueno'); end if;
  select * into r from retiros where id = p_id for update;
  if not found or r.anulado is not null then return jsonb_build_object('ok', false, 'motivo', 'no_existe'); end if;
  if exists (select 1 from cierres_dia where dia = dia_ar(r.creada)) then return jsonb_build_object('ok', false, 'motivo', 'dia_cerrado'); end if;
  update retiros set anulado = now() where id = p_id;
  insert into auditoria (rol, accion, detalle, cat) values (v_rol, 'Anuló un retiro', '$ ' || to_char(r.monto, 'FM999G999G999'), 'anula');
  return jsonb_build_object('ok', true);
end $$;

revoke all on function registrar_retiro(numeric, text, text) from public, anon;
revoke all on function anular_retiro(uuid, text) from public, anon;
grant execute on function registrar_retiro(numeric, text, text) to authenticated;
grant execute on function anular_retiro(uuid, text) to authenticated;

-- El cierre del día y del período suman los retiros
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
             from producciones where dia_ar(creada) >= p_desde and dia_ar(creada) < p_hasta),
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

-- La copia diaria también guarda los retiros
CREATE OR REPLACE FUNCTION public.hacer_respaldo()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_tablas text[] := array[
    'productos', 'pedidos', 'clientes', 'novedades', 'codigos_descuento', 'local_config', 'admins',
    'insumos', 'recetas', 'receta_ingredientes', 'ventas', 'venta_items', 'pagos', 'producciones', 'compras',
    'imprevistos', 'bajas', 'fondos', 'arqueos', 'cierres_dia', 'cierres_anio', 'caja_config', 'auditoria', 'retiros'];
  v_t text;
  v_filas jsonb;
  v_datos jsonb := '{}'::jsonb;
  v_hoy date := dia_ar(now());
begin
  -- Desde la app solo el dueño (el reloj de la base corre sin usuario)
  if auth.uid() is not null and not es_dueno_caja() then raise exception 'Solo el dueño puede hacer esto' using errcode = '42501'; end if;
  foreach v_t in array v_tablas loop
    if to_regclass('public.' || v_t) is not null then
      execute format('select coalesce(jsonb_agg(t), ''[]''::jsonb) from public.%I t', v_t) into v_filas;
      v_datos := v_datos || jsonb_build_object(v_t, v_filas);
    end if;
  end loop;
  insert into respaldos (dia, datos) values (v_hoy, v_datos)
  on conflict (dia) do update set datos = excluded.datos, creado = now();
  delete from respaldos where dia < v_hoy - 6;
  return jsonb_build_object('ok', true, 'dia', v_hoy, 'tablas', (select count(*) from jsonb_object_keys(v_datos)));
end $function$;
