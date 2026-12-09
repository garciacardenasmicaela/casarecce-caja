-- 0112: arreglo. La web pública (anon) no puede ejecutar rol_caja(), y la regla de 0111 la usaba:
-- la carta de la web dejaba de cargar. Se separa en dos reglas.
drop policy if exists "public read productos" on productos;
create policy "public read productos" on productos for select to anon, authenticated using (en_web);
drop policy if exists "caja lee productos" on productos;
create policy "caja lee productos" on productos for select to authenticated using (rol_caja() is not null);
