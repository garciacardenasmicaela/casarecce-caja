-- =====================================================================
-- CASARECCE CAJA · 0104 · Cierre automático
-- Todos los días a las 00:00 (hora de Tucumán) la base cierra el día anterior
-- y guarda sus números. El 31/12 también cierra el año con la foto del stock.
-- No depende de que haya una computadora prendida.
-- =====================================================================

-- Totales de un período [desde, hasta) en horario de Tucumán
create or replace function totales_periodo(p_desde date, p_hasta date) returns jsonb
language sql stable security definer set search_path = public as $$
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
    'nMov', (select count(*) from v) + (select n from prod) + (select n from comp) + (select n from perd)
  );
$$;

-- Foto del stock (para el cierre del año)
create or replace function foto_stock() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'mercaderiaValor', (select coalesce(round(sum(stock * costo)), 0) from insumos),
    'mercaderiaItems', (select count(*) from insumos),
    'productosUnidades', (select coalesce(sum(stock), 0) from productos),
    'productosValor', (select coalesce(round(sum(stock * costo_unitario(id))), 0) from productos));
$$;

-- Cierra todos los días que ya terminaron y todavía no tienen cierre (y el año si terminó).
-- Se puede llamar muchas veces: lo que ya está cerrado no se toca.
create or replace function cerrar_pendientes() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_hoy date := dia_ar(now());
  v_desde date;
  d date;
  v_dias int := 0;
  v_anios int := 0;
begin
  -- Desde la app solo lo puede pedir alguien de la caja (el reloj de la base corre sin usuario)
  if auth.uid() is not null and rol_caja() is null then return jsonb_build_object('dias', 0, 'anios', 0); end if;
  -- desde el último cierre (o desde el primer movimiento, como mucho 2 años atrás)
  select coalesce(max(dia) + 1, (select least(coalesce(min(dia_ar(creada)), v_hoy), v_hoy) from ventas)) into v_desde from cierres_dia;
  v_desde := greatest(v_desde, v_hoy - 730);
  d := v_desde;
  while d < v_hoy loop
    insert into cierres_dia (dia, datos) values (d, totales_periodo(d, d + 1)) on conflict (dia) do nothing;
    if found then v_dias := v_dias + 1; end if;
    if extract(month from d) = 12 and extract(day from d) = 31 then
      insert into cierres_anio (anio, datos, stock)
      values (extract(year from d)::int,
              totales_periodo(make_date(extract(year from d)::int, 1, 1), d + 1)
                || jsonb_build_object('porMes', (select jsonb_agg(totales_periodo(make_date(extract(year from d)::int, m, 1),
                                                                                (make_date(extract(year from d)::int, m, 1) + interval '1 month')::date)
                                                                order by m) from generate_series(1, 12) m)),
              foto_stock())
      on conflict (anio) do nothing;
      if found then v_anios := v_anios + 1; end if;
    end if;
    d := d + 1;
  end loop;
  if v_dias > 0 then
    insert into auditoria (rol, accion, detalle, cat) values ('sistema', 'Cierre automático', v_dias::text || ' día(s)', 'otro');
  end if;
  return jsonb_build_object('dias', v_dias, 'anios', v_anios);
end $$;

revoke all on function totales_periodo(date, date) from public, anon;
revoke all on function foto_stock() from public, anon, authenticated;
revoke all on function cerrar_pendientes() from public, anon;
grant execute on function totales_periodo(date, date) to authenticated;   -- solo devuelve datos si es dueño (ver abajo)
grant execute on function cerrar_pendientes() to authenticated;            -- la app lo llama al abrir, por si el reloj no corrió

-- totales_periodo solo para el dueño cuando se llama desde la app
create or replace function totales(p_desde date, p_hasta date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform solo_dueno();
  return totales_periodo(p_desde, p_hasta);
end $$;
revoke all on function totales(date, date) from public, anon;
revoke execute on function totales_periodo(date, date) from authenticated;
grant execute on function totales(date, date) to authenticated;

-- ---------- Reloj: todos los días a las 00:01 de Tucumán (03:01 UTC) ----------
create extension if not exists pg_cron;
select cron.unschedule('caja-cierre-diario') where exists (select 1 from cron.job where jobname = 'caja-cierre-diario');
select cron.schedule('caja-cierre-diario', '1 3 * * *', $$ select public.cerrar_pendientes(); $$);
