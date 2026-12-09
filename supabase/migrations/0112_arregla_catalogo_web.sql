-- 0112: arregla la carta de la web para los visitantes sin sesión.
-- La política de 0111 llamaba a rol_caja() también para "anon" (visitantes de la web),
-- que no tiene permiso para usar esa función (0102 se lo quita a propósito).
-- Postgres cortaba la consulta con "permission denied for function rol_caja"
-- y la web mostraba "No pudimos cargar la carta".
-- Ahora hay una política para cada tipo de usuario: el visitante solo ve lo que está en la web.

drop policy if exists "public read productos" on productos;
drop policy if exists "web lee productos" on productos;
drop policy if exists "sesion lee productos" on productos;

create policy "web lee productos" on productos
  for select to anon
  using (en_web);

create policy "sesion lee productos" on productos
  for select to authenticated
  using (en_web or es_admin() or rol_caja() is not null);
