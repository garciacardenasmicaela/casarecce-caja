-- =====================================================================
-- 0116 · Revisión general (diciembre)
--   1) Si se anula una venta que venía de un pedido de la web, el pedido vuelve a quedar
--      para cobrar (antes quedaba "entregado" aunque la venta se deshizo).
--   2) Las reservas de la web se liberan a los 7 días (no 3): hay encargos para otro día.
--   3) La copia de seguridad diaria incluye los días de producción y los remanentes.
-- =====================================================================

-- 1) Venta anulada → el pedido de la web vuelve a estar pendiente
create or replace function venta_anulada_pedido() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.anulada is null and new.anulada is not null and new.pedido_id is not null then
    update pedidos set estado = 'confirmado' where id = new.pedido_id and estado = 'entregado';
  end if;
  return new;
end $$;
revoke all on function venta_anulada_pedido() from public, anon, authenticated;
drop trigger if exists ventas_anulada_pedido on ventas;
create trigger ventas_anulada_pedido after update of anulada on ventas for each row execute function venta_anulada_pedido();

-- 2) Reservas sin retirar: 7 días
create or replace function liberar_reservas_viejas() returns int
language plpgsql security definer set search_path = public as $$
declare v record; n int := 0;
begin
  for v in select id from pedidos where reservado and estado in ('nuevo', 'confirmado') and created_at < now() - interval '7 days' loop
    perform devolver_reserva(v.id);
    n := n + 1;
  end loop;
  if n > 0 then
    insert into auditoria (rol, accion, detalle, cat) values (null, 'Liberó reservas de la web', n || ' pedidos sin retirar (más de 7 días)', 'stock');
  end if;
  return n;
end $$;
revoke all on function liberar_reservas_viejas() from public, anon, authenticated;

-- 3) Copia de seguridad con las tablas nuevas
create or replace function hacer_respaldo() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_tablas text[] := array[
    'productos', 'pedidos', 'clientes', 'novedades', 'codigos_descuento', 'local_config', 'admins',
    'insumos', 'recetas', 'receta_ingredientes', 'ventas', 'venta_items', 'pagos', 'producciones', 'compras',
    'imprevistos', 'bajas', 'fondos', 'arqueos', 'cierres_dia', 'cierres_anio', 'caja_config', 'auditoria', 'retiros',
    'jornadas', 'jornada_consumos', 'remanentes'];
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
revoke all on function hacer_respaldo() from public, anon, authenticated;
