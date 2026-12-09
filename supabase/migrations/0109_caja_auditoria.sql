-- 0109: ajustes de seguridad que marcó el Security Advisor de Supabase.
-- Se puede correr más de una vez.

-- 1) Funciones sin search_path fijo
alter function public.normalizar_codigo(text) set search_path = public;
alter function public.generar_codigo() set search_path = public;
alter function public.dia_ar(timestamptz) set search_path = public;
alter function public.recargo_medio(text) set search_path = public;
alter function public.recargo_pct(text) set search_path = public;
alter function public.con_recargo(numeric, text) set search_path = public;
alter function public.sin_recargo(numeric, text) set search_path = public;
alter function public.numero_wa(text) set search_path = public;
alter function public.pesos_txt(numeric) set search_path = public;

-- 2) pg_net fuera de "public" (sus funciones siguen en el esquema net)
do $$
begin
  if exists (select 1 from pg_extension e join pg_namespace n on n.oid = e.extnamespace
             where e.extname = 'pg_net' and n.nspname = 'public') then
    drop extension pg_net;
    create extension pg_net with schema extensions;
  end if;
end $$;

-- 3) Las fotos del bucket público se ven por su enlace; listar el bucket solo el admin
drop policy if exists "public read imagenes productos" on storage.objects;
drop policy if exists "admin lista imagenes productos" on storage.objects;
create policy "admin lista imagenes productos" on storage.objects
  for select to authenticated using (bucket_id = 'productos' and public.es_admin());

-- 4) Tareas que solo corre el reloj del servidor
revoke all on function public.hacer_respaldo() from public, anon, authenticated;
revoke all on function public.vencimientos(int) from public, anon, authenticated;
revoke all on function public.texto_resumen(date) from public, anon, authenticated;
