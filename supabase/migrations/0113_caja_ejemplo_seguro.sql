-- =====================================================================
-- 0113 · "Borrar datos de ejemplo" seguro
-- Los nombres de la mercadería de ejemplo (Ricota, Manteca, Muzzarella…) coinciden con
-- mercadería real. Ahora solo se borra lo que se cargó junto con el ejemplo
-- (dentro de los 5 minutos de la "Harina 0000" de ejemplo), y nada si ya se cargó
-- el recetario real o si la "Harina 0000" no existe.
-- =====================================================================
create or replace function borrar_datos_ejemplo() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_nombres text[] := array['Harina 0000', 'Sémola', 'Huevos', 'Ricota', 'Espinaca', 'Nueces', 'Carne de ternera', 'Muzzarella',
    'Albahaca fresca', 'Tomate triturado', 'Aceite de oliva', 'Azúcar', 'Manteca', 'Dulce de leche repostero', 'Chocolate semiamargo',
    'Frutos rojos', 'Crema de leche', 'Jamón cocido', 'Limón'];
  v_semilla timestamptz;
  v_ids uuid[];
  v_recetas int := 0;
  v_insumos int := 0;
begin
  perform solo_dueno();
  select min(created_at) into v_semilla from insumos where nombre = 'Harina 0000';
  if v_semilla is null
     or exists (select 1 from auditoria where accion in ('Cargó el recetario real', 'Importó datos del sistema anterior')) then
    return jsonb_build_object('ok', true, 'recetas', 0, 'insumos', 0);
  end if;
  select coalesce(array_agg(id), '{}') into v_ids from insumos
   where nombre = any (v_nombres) and created_at between v_semilla - interval '5 minutes' and v_semilla + interval '5 minutes';
  -- Recetas que solo usan mercadería de ejemplo y nunca se fabricaron
  with borrar as (
    select r.id from recetas r
     where not exists (select 1 from producciones pr where pr.receta_id = r.id)
       and exists (select 1 from receta_ingredientes ri where ri.receta_id = r.id)
       and not exists (select 1 from receta_ingredientes ri where ri.receta_id = r.id and not (ri.insumo_id = any (v_ids)))
  )
  delete from recetas where id in (select id from borrar);
  get diagnostics v_recetas = row_count;
  delete from insumos i
   where i.id = any (v_ids)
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
