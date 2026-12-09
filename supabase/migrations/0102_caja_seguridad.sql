-- =====================================================================
-- CASARECCE CAJA · 0102 · Seguridad
--
-- Cómo funciona:
-- 1) La computadora del local entra UNA vez con una cuenta de Supabase (email + contraseña).
--    Esa cuenta tiene que estar anotada en "caja_cuentas".
-- 2) Para usar la caja se elige Dueño o Cajero y se pone la clave de 4 números.
--    La clave la verifica la base (guardada cifrada) y hay límite de intentos.
-- 3) La base recuerda qué rol está activo en esa cuenta ("caja_sesiones") por 14 horas.
-- 4) Las reglas (RLS) dejan hacer a cada rol solo lo suyo: el cajero no ve costos,
--    recetas ni historial completo, y nadie puede cambiar ventas a mano.
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

-- Cuentas de Supabase que pueden usar la caja (las computadoras del local)
create table if not exists caja_cuentas (
  user_id uuid primary key references auth.users(id) on delete cascade,
  nombre text not null default 'Computadora del local'
);
-- Claves de 4 números, cifradas
create table if not exists caja_pines (
  rol text primary key check (rol in ('dueno', 'cajero')),
  hash text not null,
  actualizado timestamptz not null default now()
);
-- Qué rol está usando cada cuenta ahora
create table if not exists caja_sesiones (
  user_id uuid primary key references auth.users(id) on delete cascade,
  rol text not null check (rol in ('dueno', 'cajero')),
  desde timestamptz not null default now(),
  hasta timestamptz not null
);

alter table caja_cuentas  enable row level security;  -- sin policies: solo las funciones de abajo las usan
alter table caja_pines    enable row level security;
alter table caja_sesiones enable row level security;

-- Claves iniciales: dueño 1234 · cajero 0000 (cambiarlas desde Más → Seguridad)
insert into caja_pines (rol, hash) values
  ('dueno',  extensions.crypt('1234', extensions.gen_salt('bf'))),
  ('cajero', extensions.crypt('0000', extensions.gen_salt('bf')))
on conflict (rol) do nothing;

-- ---------- Funciones de ayuda ----------
create or replace function es_cuenta_caja() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from caja_cuentas where user_id = auth.uid());
$$;

-- Rol activo de quien llama ('dueno', 'cajero' o null si no entró)
create or replace function rol_caja() returns text
language sql stable security definer set search_path = public as $$
  select s.rol from caja_sesiones s
   join caja_cuentas c on c.user_id = s.user_id
   where s.user_id = auth.uid() and s.hasta > now();
$$;

create or replace function es_dueno_caja() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(rol_caja() = 'dueno', false);
$$;

-- Límite de intentos por cuenta (no por IP): p_max intentos cada p_segundos
create or replace function caja_permitir(p_accion text, p_max int, p_segundos int) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_clave text := 'caja:' || p_accion || ':' || coalesce(auth.uid()::text, 'anon');
  v_n int;
begin
  insert into limite_intentos (clave, ventana_inicio, intentos) values (v_clave, now(), 1)
  on conflict (clave) do update set
    intentos = case when limite_intentos.ventana_inicio < now() - make_interval(secs => p_segundos)
                    then 1 else limite_intentos.intentos + 1 end,
    ventana_inicio = case when limite_intentos.ventana_inicio < now() - make_interval(secs => p_segundos)
                          then now() else limite_intentos.ventana_inicio end
  returning intentos into v_n;
  return v_n <= p_max;
end $$;

-- Anota una acción en el registro (lo usan las otras funciones y la app)
create or replace function registrar_accion(p_accion text, p_detalle text default '', p_cat text default 'otro') returns void
language plpgsql security definer set search_path = public as $$
begin
  if rol_caja() is null then raise exception 'Sin permiso' using errcode = '42501'; end if;
  insert into auditoria (rol, accion, detalle, cat)
  values (rol_caja(), left(p_accion, 120), left(coalesce(p_detalle, ''), 500),
          case when p_cat in ('venta', 'anula', 'precio', 'stock', 'acceso', 'otro') then p_cat else 'otro' end);
end $$;

-- ¿La clave de 4 números es correcta?
create or replace function pin_correcto(p_rol text, p_pin text) returns boolean
language sql stable security definer set search_path = public, extensions as $$
  select exists (select 1 from caja_pines where rol = p_rol and hash = extensions.crypt(coalesce(p_pin, ''), hash));
$$;

-- ---------- Entrar, salir y cambiar clave ----------
create or replace function entrar_caja(p_rol text, p_pin text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not es_cuenta_caja() then return jsonb_build_object('ok', false, 'motivo', 'cuenta_no_habilitada'); end if;
  if p_rol not in ('dueno', 'cajero') then return jsonb_build_object('ok', false, 'motivo', 'datos_invalidos'); end if;
  if not caja_permitir('pin', 8, 300) then return jsonb_build_object('ok', false, 'motivo', 'demasiados_intentos'); end if;
  if not pin_correcto(p_rol, p_pin) then return jsonb_build_object('ok', false, 'motivo', 'clave_incorrecta'); end if;

  insert into caja_sesiones (user_id, rol, desde, hasta) values (auth.uid(), p_rol, now(), now() + interval '14 hours')
  on conflict (user_id) do update set rol = excluded.rol, desde = excluded.desde, hasta = excluded.hasta;
  insert into auditoria (rol, accion, detalle, cat)
  values (p_rol, 'Entró al sistema', case p_rol when 'dueno' then 'Dueño' else 'Cajero/a' end, 'acceso');
  return jsonb_build_object('ok', true, 'rol', p_rol);
end $$;

create or replace function salir_caja() returns void
language plpgsql security definer set search_path = public as $$
begin
  if rol_caja() is not null then
    insert into auditoria (rol, accion, cat) values (rol_caja(), 'Salió del sistema', 'acceso');
  end if;
  delete from caja_sesiones where user_id = auth.uid();
end $$;

-- Para cosas que necesitan al dueño cuando está el cajero (descuento, anular):
-- se pide la clave del dueño en ese momento.
create or replace function autoriza_dueno(p_pin text) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if es_dueno_caja() then return true; end if;
  if p_pin is null or rol_caja() is null then return false; end if;
  if not caja_permitir('pin', 8, 300) then return false; end if;
  return pin_correcto('dueno', p_pin);
end $$;

-- La pantalla pregunta si la clave del dueño es correcta antes de seguir (con límite de intentos).
-- Igual, cada operación vuelve a verificarla en la base.
create or replace function verificar_pin_dueno(p_pin text) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if rol_caja() is null then return false; end if;
  if not caja_permitir('pin', 8, 300) then return false; end if;
  return pin_correcto('dueno', p_pin);
end $$;

create or replace function cambiar_pin(p_rol text, p_pin text) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not es_dueno_caja() then raise exception 'Solo el dueño puede cambiar las claves' using errcode = '42501'; end if;
  if p_rol not in ('dueno', 'cajero') or p_pin !~ '^\d{4}$' then raise exception 'La clave tiene que ser de 4 números'; end if;
  update caja_pines set hash = extensions.crypt(p_pin, extensions.gen_salt('bf')), actualizado = now() where rol = p_rol;
  insert into auditoria (rol, accion, detalle, cat)
  values ('dueno', 'Cambió una clave', case p_rol when 'dueno' then 'Dueño' else 'Cajero/a' end, 'acceso');
end $$;

-- true si siguen las claves de fábrica (para avisar que hay que cambiarlas)
create or replace function claves_de_fabrica() returns boolean
language sql stable security definer set search_path = public as $$
  select es_cuenta_caja() and pin_correcto('dueno', '1234') and pin_correcto('cajero', '0000');
$$;

-- ---------- Reglas de acceso (RLS) ----------
alter table insumos             enable row level security;
alter table recetas             enable row level security;
alter table receta_ingredientes enable row level security;
alter table ventas              enable row level security;
alter table venta_items         enable row level security;
alter table pagos               enable row level security;
alter table producciones        enable row level security;
alter table compras             enable row level security;
alter table imprevistos         enable row level security;
alter table bajas               enable row level security;
alter table fondos              enable row level security;
alter table arqueos             enable row level security;
alter table cierres_dia         enable row level security;
alter table cierres_anio        enable row level security;
alter table caja_config         enable row level security;
alter table auditoria           enable row level security;

-- Productos (tabla de la web): el dueño de la caja también puede editarlos (precio, stock, alta y baja)
drop policy if exists "caja dueno all productos" on productos;
create policy "caja dueno all productos" on productos for all to authenticated
  using (es_dueno_caja()) with check (es_dueno_caja());

-- Mercadería y recetas: solo el dueño (el cajero no ve costos)
drop policy if exists "caja dueno insumos" on insumos;
create policy "caja dueno insumos" on insumos for all to authenticated using (es_dueno_caja()) with check (es_dueno_caja());
drop policy if exists "caja dueno recetas" on recetas;
create policy "caja dueno recetas" on recetas for all to authenticated using (es_dueno_caja()) with check (es_dueno_caja());
drop policy if exists "caja dueno receta_ingredientes" on receta_ingredientes;
create policy "caja dueno receta_ingredientes" on receta_ingredientes for all to authenticated using (es_dueno_caja()) with check (es_dueno_caja());

-- Ventas y pagos: los dos roles las ven; se crean y cambian SOLO con las funciones (registrar_venta, anular_venta…)
drop policy if exists "caja lee ventas" on ventas;
create policy "caja lee ventas" on ventas for select to authenticated using (rol_caja() is not null);
drop policy if exists "caja lee venta_items" on venta_items;
create policy "caja lee venta_items" on venta_items for select to authenticated using (rol_caja() is not null);
drop policy if exists "caja lee pagos" on pagos;
create policy "caja lee pagos" on pagos for select to authenticated using (rol_caja() is not null);

-- Producción, compras, imprevistos, bajas: el dueño las ve; se crean con funciones
drop policy if exists "caja dueno lee producciones" on producciones;
create policy "caja dueno lee producciones" on producciones for select to authenticated using (es_dueno_caja());
drop policy if exists "caja dueno lee compras" on compras;
create policy "caja dueno lee compras" on compras for select to authenticated using (es_dueno_caja());
drop policy if exists "caja dueno lee imprevistos" on imprevistos;
create policy "caja dueno lee imprevistos" on imprevistos for select to authenticated using (es_dueno_caja());
drop policy if exists "caja dueno lee bajas" on bajas;
create policy "caja dueno lee bajas" on bajas for select to authenticated using (es_dueno_caja());

-- Fondo inicial: los dos roles lo ven y lo cargan
drop policy if exists "caja fondos" on fondos;
create policy "caja fondos" on fondos for all to authenticated using (rol_caja() is not null) with check (rol_caja() is not null);
-- Arqueo: solo el dueño
drop policy if exists "caja dueno arqueos" on arqueos;
create policy "caja dueno arqueos" on arqueos for all to authenticated using (es_dueno_caja()) with check (es_dueno_caja());

-- Cierres: los dos roles ven los del día (el cajero ve "ayer quedó cerrado"); el del año solo el dueño.
drop policy if exists "caja lee cierres_dia" on cierres_dia;
create policy "caja lee cierres_dia" on cierres_dia for select to authenticated using (rol_caja() is not null);
drop policy if exists "caja dueno lee cierres_anio" on cierres_anio;
create policy "caja dueno lee cierres_anio" on cierres_anio for select to authenticated using (es_dueno_caja());

-- Configuración: los dos la leen, el dueño la cambia
drop policy if exists "caja lee config" on caja_config;
create policy "caja lee config" on caja_config for select to authenticated using (rol_caja() is not null);
drop policy if exists "caja dueno cambia config" on caja_config;
create policy "caja dueno cambia config" on caja_config for update to authenticated using (es_dueno_caja()) with check (es_dueno_caja());

-- Registro de acciones: solo el dueño lo lee; se escribe con registrar_accion()
drop policy if exists "caja dueno lee auditoria" on auditoria;
create policy "caja dueno lee auditoria" on auditoria for select to authenticated using (es_dueno_caja());

-- Pedidos de la web: la caja los ve y les cambia el estado (para cobrarlos en el local)
drop policy if exists "caja lee pedidos" on pedidos;
create policy "caja lee pedidos" on pedidos for select to authenticated using (rol_caja() is not null);
drop policy if exists "caja actualiza pedidos" on pedidos;
create policy "caja actualiza pedidos" on pedidos for update to authenticated using (rol_caja() is not null) with check (rol_caja() is not null);

-- ---------- Quién puede llamar a cada función ----------
-- (Supabase deja llamar a "anon" por defecto: se lo sacamos)
revoke all on function es_cuenta_caja() from public, anon;
revoke all on function rol_caja() from public, anon;
revoke all on function es_dueno_caja() from public, anon;
revoke all on function caja_permitir(text, int, int) from public, anon, authenticated;
revoke all on function pin_correcto(text, text) from public, anon, authenticated;
revoke all on function registrar_accion(text, text, text) from public, anon;
revoke all on function entrar_caja(text, text) from public, anon;
revoke all on function salir_caja() from public, anon;
revoke all on function autoriza_dueno(text) from public, anon, authenticated;
revoke all on function cambiar_pin(text, text) from public, anon;
revoke all on function verificar_pin_dueno(text) from public, anon;
revoke all on function claves_de_fabrica() from public, anon;
grant execute on function es_cuenta_caja(), rol_caja(), es_dueno_caja(), claves_de_fabrica() to authenticated;
grant execute on function registrar_accion(text, text, text), entrar_caja(text, text), salir_caja(), cambiar_pin(text, text), verificar_pin_dueno(text) to authenticated;
