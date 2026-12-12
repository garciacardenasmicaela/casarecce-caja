-- =====================================================================
-- 0114 · Días de producción, lo que dio la máquina y remanentes
-- No todos los días se produce: se "inicia" la producción del día y se "termina".
-- Todo lo que se fabrica ese día queda en la jornada: lo esperado, lo que dio
-- la máquina de verdad, el remanente (planchas o unidades sueltas que sobran),
-- la mercadería usada y lo que se tiró.
-- =====================================================================

-- ---------- Jornadas: una por día ----------
create table if not exists jornadas (
  id uuid primary key default gen_random_uuid(),
  dia date not null unique,
  inicio timestamptz not null default now(),
  fin timestamptz,
  notas text check (length(notas) <= 500)
);
create index if not exists jornadas_dia_idx on jornadas (dia desc);

-- ---------- Producto: cómo se arma una caja y lo que sobra suelto ----------
alter table productos add column if not exists por_caja int check (por_caja between 1 and 1000);
alter table productos add column if not exists suelto text not null default 'unidad' check (suelto in ('unidad', 'plancha'));
alter table productos add column if not exists remanente numeric(12,3) not null default 0 check (remanente >= 0);

-- ---------- Producciones: esperado vs. lo que salió ----------
alter table producciones add column if not exists jornada_id uuid references jornadas(id) on delete set null;
alter table producciones add column if not exists esperado numeric(12,3);
alter table producciones add column if not exists remanente numeric(12,3) not null default 0;
alter table producciones drop constraint if exists producciones_unidades_check;
alter table producciones add constraint producciones_unidades_check check (unidades >= 0);
create index if not exists producciones_jornada_idx on producciones (jornada_id);

-- Lo que se tiró (masa, relleno…) también queda en la jornada del día
alter table imprevistos add column if not exists jornada_id uuid references jornadas(id) on delete set null;

-- ---------- Mercadería que se usó en cada jornada ----------
create table if not exists jornada_consumos (
  id uuid primary key default gen_random_uuid(),
  jornada_id uuid not null references jornadas(id) on delete cascade,
  creada timestamptz not null default now(),
  insumo_id uuid references insumos(id) on delete set null,
  nombre text not null,
  unidad text not null,
  cantidad numeric(12,3) not null check (cantidad > 0),
  costo numeric(12,2) not null default 0
);
create index if not exists jornada_consumos_idx on jornada_consumos (jornada_id);

-- ---------- Movimientos de remanentes ----------
create table if not exists remanentes (
  id uuid primary key default gen_random_uuid(),
  creada timestamptz not null default now(),
  jornada_id uuid references jornadas(id) on delete set null,
  producto_id uuid references productos(id) on delete set null,
  nombre text not null,
  cantidad numeric(12,3) not null,        -- + sobró · − se usó o se tiró
  motivo text not null check (motivo in ('sobrante', 'armó cajas', 'descarte')),
  nota text check (length(nota) <= 120)
);
create index if not exists remanentes_creada_idx on remanentes (creada desc);

-- Solo el dueño lee estas tablas; se escriben únicamente con las funciones de abajo
alter table jornadas enable row level security;
alter table jornada_consumos enable row level security;
alter table remanentes enable row level security;
drop policy if exists "dueño lee jornadas" on jornadas;
drop policy if exists "dueño lee consumos" on jornada_consumos;
drop policy if exists "dueño lee remanentes" on remanentes;
create policy "dueño lee jornadas" on jornadas for select to authenticated using (es_dueno_caja());
create policy "dueño lee consumos" on jornada_consumos for select to authenticated using (es_dueno_caja());
create policy "dueño lee remanentes" on remanentes for select to authenticated using (es_dueno_caja());
revoke insert, update, delete on jornadas, jornada_consumos, remanentes from anon, authenticated;
revoke all on jornadas, jornada_consumos, remanentes from anon;

-- La jornada abierta de hoy (o null)
create or replace function jornada_abierta() returns uuid
language sql stable security definer set search_path = public as $$
  select id from jornadas where dia = dia_ar(now()) and fin is null
$$;

-- Los imprevistos que se cargan durante la producción quedan en la jornada
create or replace function imprevisto_en_jornada() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.jornada_id is null then new.jornada_id := jornada_abierta(); end if;
  return new;
end $$;
drop trigger if exists imprevistos_jornada on imprevistos;
create trigger imprevistos_jornada before insert on imprevistos for each row execute function imprevisto_en_jornada();

-- ---------- Iniciar y terminar el día de producción ----------
create or replace function iniciar_produccion() returns jsonb
language plpgsql security definer set search_path = public as $$
declare j jornadas%rowtype;
begin
  perform solo_dueno();
  select * into j from jornadas where dia = dia_ar(now()) for update;
  if found then
    if j.fin is not null then
      -- Se había terminado: se vuelve a abrir (una sola producción por día)
      update jornadas set fin = null where id = j.id;
      insert into auditoria (rol, accion, detalle, cat) values ('dueno', 'Reabrió la producción', to_char(j.dia, 'DD/MM'), 'stock');
    end if;
    return jsonb_build_object('ok', true, 'id', j.id);
  end if;
  insert into jornadas (dia) values (dia_ar(now())) returning * into j;
  insert into auditoria (rol, accion, detalle, cat) values ('dueno', 'Inició la producción', to_char(j.dia, 'DD/MM'), 'stock');
  return jsonb_build_object('ok', true, 'id', j.id);
end $$;

create or replace function terminar_produccion(p_notas text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_id uuid := jornada_abierta();
begin
  perform solo_dueno();
  if v_id is null then return jsonb_build_object('ok', false, 'motivo', 'sin_jornada'); end if;
  update jornadas set fin = now(), notas = nullif(left(trim(coalesce(p_notas, '')), 500), '') where id = v_id;
  insert into auditoria (rol, accion, detalle, cat) values ('dueno', 'Terminó la producción', to_char(dia_ar(now()), 'DD/MM'), 'stock');
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

-- ---------- Registrar lo que se fabricó (dentro de la jornada) ----------
-- p: [{receta_id, unidades (lo que se puso a hacer), real? (lo que dio), remanente? (planchas/unidades sueltas)}]
create or replace function registrar_produccion(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_j uuid := jornada_abierta();
  v_faltan jsonb;
  v_costo numeric := 0;
  v_unid numeric := 0;
  v_c numeric;
  v_real numeric;
  x record;
  ing record;
begin
  perform solo_dueno();
  if v_j is null then return jsonb_build_object('ok', false, 'motivo', 'sin_jornada'); end if;
  if jsonb_typeof(p) is distinct from 'array' or jsonb_array_length(p) = 0 then return jsonb_build_object('ok', false, 'motivo', 'datos_invalidos'); end if;

  create temp table _plan on commit drop as
    select r.id as receta_id, r.producto_id, r.insumo_id, r.rinde,
           sum(y.unidades) as unidades, sum(coalesce(y.real, y.unidades)) as real, sum(coalesce(y.remanente, 0)) as remanente
      from jsonb_to_recordset(p) as y(receta_id uuid, unidades numeric, real numeric, remanente numeric)
      join recetas r on r.id = y.receta_id
     where y.unidades > 0
     group by r.id, r.producto_id, r.insumo_id, r.rinde;
  if not exists (select 1 from _plan) or exists (select 1 from _plan where real < 0 or remanente < 0 or real > unidades * 10 + 1000) then
    return jsonb_build_object('ok', false, 'motivo', 'datos_invalidos');
  end if;
  -- Los productos van por unidad entera (lo que se pone a hacer y lo que dio)
  if exists (select 1 from _plan where producto_id is not null and (unidades <> round(unidades) or real <> round(real))) then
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

  -- La mercadería que se usó queda anotada en la jornada
  insert into jornada_consumos (jornada_id, insumo_id, nombre, unidad, cantidad, costo)
  select v_j, i.id, i.nombre, i.unidad, round(n.cantidad, 3), round(n.cantidad * i.costo, 2)
    from (select insumo_id, sum(cantidad) as cantidad from _uso group by insumo_id) n
    join insumos i on i.id = n.insumo_id
   where round(n.cantidad, 3) > 0;

  update insumos i set stock = greatest(0, i.stock - n.cantidad)
    from (select insumo_id, sum(cantidad) as cantidad from _uso group by insumo_id) n where i.id = n.insumo_id;

  -- Preparaciones (las pedidas y las que se hicieron en el momento)
  for x in select h.receta_id, r.insumo_id, i.nombre, sum(h.cantidad) as cantidad,
                  sum(case when h.directa then h.cantidad else 0 end) as suma
             from _hacer h join recetas r on r.id = h.receta_id join insumos i on i.id = r.insumo_id
            group by h.receta_id, r.insumo_id, i.nombre loop
    select unitario into v_c from _costos where receta_id = x.receta_id;
    v_real := 0;
    if x.suma > 0 then
      -- Lo que se pidió hacer queda en stock: lo que salió de verdad, con el costo de lo que se puso
      select real into v_real from _plan where receta_id = x.receta_id;
      if v_real > 0 then
        update insumos set costo = round((stock * costo + x.suma * v_c) / (stock + v_real), 2),
                           stock = stock + v_real
         where id = x.insumo_id;
      end if;
      v_costo := v_costo + round(v_c * x.suma);
    end if;
    insert into producciones (receta_id, insumo_id, nombre, unidades, esperado, costo, jornada_id)
    values (x.receta_id, x.insumo_id, x.nombre, round(x.cantidad - x.suma + coalesce(v_real, 0), 3), round(x.cantidad, 3),
            round(v_c * x.cantidad), v_j);
  end loop;

  -- Productos: entra al stock lo que dio la máquina; lo que sobra suelto va a remanentes
  for x in select pl.*, pr.nombre from _plan pl join productos pr on pr.id = pl.producto_id loop
    select unitario into v_c from _costos where receta_id = x.receta_id;
    update productos set stock = least(99999, stock + x.real::int), remanente = remanente + x.remanente where id = x.producto_id;
    insert into producciones (receta_id, producto_id, nombre, unidades, esperado, remanente, costo, jornada_id)
    values (x.receta_id, x.producto_id, x.nombre, x.real, x.unidades, x.remanente, round(v_c * x.unidades), v_j);
    if x.remanente > 0 then
      insert into remanentes (jornada_id, producto_id, nombre, cantidad, motivo) values (v_j, x.producto_id, x.nombre, x.remanente, 'sobrante');
    end if;
    v_costo := v_costo + round(v_c * x.unidades);
    v_unid := v_unid + x.real;
  end loop;

  insert into auditoria (rol, accion, detalle, cat)
  values ('dueno', 'Producción', v_unid::text || ' unidades · $ ' || to_char(v_costo, 'FM999G999G999'), 'stock');
  return jsonb_build_object('ok', true, 'unidades', v_unid, 'costo', v_costo,
    'preparado', (select coalesce(jsonb_agg(jsonb_build_object('nombre', i.nombre, 'unidad', i.unidad, 'cantidad', round(z.c, 3))), '[]'::jsonb)
                    from (select r.insumo_id, sum(h.cantidad) c from _hacer h join recetas r on r.id = h.receta_id where not h.directa group by 1) z
                    join insumos i on i.id = z.insumo_id));
end $$;

-- ---------- Remanentes ----------
-- Cómo se arma una caja: cuántas planchas o unidades lleva
create or replace function config_remanente(p_producto uuid, p_por_caja int, p_suelto text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform solo_dueno();
  if p_suelto not in ('unidad', 'plancha') or (p_por_caja is not null and p_por_caja not between 1 and 1000) then
    return jsonb_build_object('ok', false, 'motivo', 'datos_invalidos');
  end if;
  update productos set por_caja = p_por_caja, suelto = p_suelto where id = p_producto;
  if not found then return jsonb_build_object('ok', false, 'motivo', 'producto_inexistente'); end if;
  return jsonb_build_object('ok', true);
end $$;

-- Con el remanente se arman cajas completas (suman al stock)
create or replace function armar_cajas(p_producto uuid, p_cajas int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare pr productos%rowtype; v_usa numeric;
begin
  perform solo_dueno();
  select * into pr from productos where id = p_producto for update;
  if not found or pr.por_caja is null or coalesce(p_cajas, 0) <= 0 then return jsonb_build_object('ok', false, 'motivo', 'datos_invalidos'); end if;
  v_usa := p_cajas * pr.por_caja;
  if v_usa > pr.remanente + 0.0005 then return jsonb_build_object('ok', false, 'motivo', 'no_alcanza'); end if;
  update productos set remanente = greatest(0, remanente - v_usa), stock = least(99999, stock + p_cajas) where id = pr.id;
  insert into remanentes (jornada_id, producto_id, nombre, cantidad, motivo, nota)
  values (jornada_abierta(), pr.id, pr.nombre, -v_usa, 'armó cajas', p_cajas || ' ' || case when p_cajas = 1 then 'caja' else 'cajas' end);
  insert into auditoria (rol, accion, detalle, cat) values ('dueno', 'Armó cajas con remanente', p_cajas || ' × ' || pr.nombre, 'stock');
  return jsonb_build_object('ok', true);
end $$;

-- Remanente que se tira, se vende suelto o se corrige
create or replace function descartar_remanente(p_producto uuid, p_cantidad numeric, p_motivo text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare pr productos%rowtype;
begin
  perform solo_dueno();
  select * into pr from productos where id = p_producto for update;
  if not found or coalesce(p_cantidad, 0) <= 0 or p_cantidad > pr.remanente + 0.0005 then
    return jsonb_build_object('ok', false, 'motivo', 'datos_invalidos');
  end if;
  update productos set remanente = greatest(0, remanente - p_cantidad) where id = pr.id;
  insert into remanentes (jornada_id, producto_id, nombre, cantidad, motivo, nota)
  values (jornada_abierta(), pr.id, pr.nombre, -p_cantidad, 'descarte', left(coalesce(p_motivo, ''), 120));
  insert into auditoria (rol, accion, detalle, cat) values ('dueno', 'Sacó remanente', p_cantidad::text || ' × ' || pr.nombre || ' · ' || coalesce(p_motivo, ''), 'stock');
  return jsonb_build_object('ok', true);
end $$;

-- ---------- Resumen de una jornada (para ver días anteriores) ----------
create or replace function resumen_jornada(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare j jornadas%rowtype;
begin
  perform solo_dueno();
  select * into j from jornadas where id = p_id;
  if not found then return null; end if;
  return jsonb_build_object(
    'id', j.id, 'dia', j.dia, 'inicio', j.inicio, 'fin', j.fin, 'notas', j.notas,
    'producido', (select coalesce(jsonb_agg(jsonb_build_object(
        'nombre', pr.nombre, 'prep', pr.insumo_id is not null,
        'unidad', case when pr.insumo_id is not null then coalesce(i.unidad, 'kg') else coalesce(p.unidad, 'caja') end,
        'suelto', coalesce(p.suelto, 'unidad'),
        'esperado', coalesce(pr.esperado, pr.unidades), 'real', pr.unidades, 'remanente', pr.remanente, 'costo', pr.costo,
        'hora', pr.creada) order by pr.creada), '[]'::jsonb)
      from producciones pr left join productos p on p.id = pr.producto_id left join insumos i on i.id = pr.insumo_id
      where pr.jornada_id = j.id),
    'usado', (select coalesce(jsonb_agg(jsonb_build_object('nombre', nombre, 'unidad', unidad, 'cantidad', cantidad, 'costo', costo) order by nombre), '[]'::jsonb)
      from (select nombre, unidad, sum(cantidad) cantidad, sum(costo) costo from jornada_consumos where jornada_id = j.id group by nombre, unidad) c),
    'tirado', (select coalesce(jsonb_agg(jsonb_build_object('nombre', nombre, 'unidad', unidad, 'cantidad', cantidad, 'costo', costo, 'motivo', motivo) order by creada), '[]'::jsonb)
      from imprevistos where jornada_id = j.id),
    'remanentes', (select coalesce(jsonb_agg(jsonb_build_object('nombre', nombre, 'cantidad', cantidad, 'motivo', motivo, 'nota', nota) order by creada), '[]'::jsonb)
      from remanentes where jornada_id = j.id)
  );
end $$;

revoke all on function jornada_abierta() from public, anon;
revoke all on function imprevisto_en_jornada() from public, anon, authenticated;
revoke all on function iniciar_produccion() from public, anon;
revoke all on function terminar_produccion(text) from public, anon;
revoke all on function registrar_produccion(jsonb) from public, anon;
revoke all on function config_remanente(uuid, int, text) from public, anon;
revoke all on function armar_cajas(uuid, int) from public, anon;
revoke all on function descartar_remanente(uuid, numeric, text) from public, anon;
revoke all on function resumen_jornada(uuid) from public, anon;
grant execute on function jornada_abierta(), iniciar_produccion(), terminar_produccion(text), registrar_produccion(jsonb),
  config_remanente(uuid, int, text), armar_cajas(uuid, int), descartar_remanente(uuid, numeric, text), resumen_jornada(uuid) to authenticated;
