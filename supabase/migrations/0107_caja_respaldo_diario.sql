-- =====================================================================
-- CASARECCE CAJA · 0107 · Copia de seguridad diaria dentro de la base
--
-- Todas las noches (03:30 de Tucumán) se guarda una foto completa de los
-- datos (caja + productos y pedidos de la web) en la tabla `respaldos`.
-- Se guardan los últimos 7 días. Sirve si alguien borra o cambia algo por
-- error. Para estar a salvo aunque se pierda el proyecto entero está además
-- la copia FUERA de Supabase (GitHub Actions, ver .github/workflows).
-- No se copian claves, sesiones ni intentos de acceso.
-- =====================================================================

create table if not exists respaldos (
  dia date primary key,
  creado timestamptz not null default now(),
  datos jsonb not null
);
alter table respaldos enable row level security;
drop policy if exists "caja dueno lee respaldos" on respaldos;
create policy "caja dueno lee respaldos" on respaldos for select to authenticated using (es_dueno_caja());
revoke all on respaldos from anon;

create or replace function hacer_respaldo() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_tablas text[] := array[
    'productos', 'pedidos', 'clientes', 'novedades', 'codigos_descuento', 'local_config', 'admins',
    'insumos', 'recetas', 'receta_ingredientes', 'ventas', 'venta_items', 'pagos', 'producciones', 'compras',
    'imprevistos', 'bajas', 'fondos', 'arqueos', 'cierres_dia', 'cierres_anio', 'caja_config', 'auditoria'];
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
end $$;
revoke all on function hacer_respaldo() from public, anon;
grant execute on function hacer_respaldo() to authenticated;

select cron.unschedule('caja-respaldo-diario') where exists (select 1 from cron.job where jobname = 'caja-respaldo-diario');
select cron.schedule('caja-respaldo-diario', '30 6 * * *', $$ select public.hacer_respaldo(); $$);
