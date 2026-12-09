-- =====================================================================
-- CASARECCE CAJA · 0105 · DATOS DE EJEMPLO (OPCIONAL)
-- Carga mercadería y recetas de ejemplo para los productos que ya tiene la web
-- (los busca por nombre). Sirve para probar costos y producción.
-- Cuando tengan las recetas reales, se corrigen desde la pantalla Recetas.
-- Si un producto no existe con ese nombre, su receta simplemente no se carga.
-- =====================================================================

insert into insumos (nombre, unidad, stock, costo, minimo)
select x.* from (values
  ('Harina 0000', 'kg', 18.5, 1100, 8), ('Sémola', 'kg', 12, 1900, 5), ('Huevos', 'u', 96, 280, 60),
  ('Ricota', 'kg', 8, 6500, 3), ('Espinaca', 'kg', 4, 3200, 2), ('Nueces', 'kg', 1.2, 18000, 1),
  ('Carne de ternera', 'kg', 9, 11000, 4), ('Muzzarella', 'kg', 6, 9500, 3), ('Albahaca fresca', 'kg', 0.4, 12000, 0.3),
  ('Tomate triturado', 'kg', 20, 2200, 8), ('Aceite de oliva', 'l', 5, 9800, 2), ('Azúcar', 'kg', 15, 1300, 6),
  ('Manteca', 'kg', 5, 9000, 2), ('Dulce de leche repostero', 'kg', 6, 5800, 2), ('Chocolate semiamargo', 'kg', 4, 14000, 2),
  ('Frutos rojos', 'kg', 2, 12500, 1), ('Crema de leche', 'l', 6, 4800, 2), ('Jamón cocido', 'kg', 4, 12000, 2), ('Limón', 'u', 30, 250, 10)
) as x(nombre, unidad, stock, costo, minimo)
where not exists (select 1 from insumos i where lower(i.nombre) = lower(x.nombre));

-- Unidad de venta de cada producto de la web
update productos set unidad = x.unidad from (values
  ('Sorrentinos de Ternera Braseada y Albahaca', 'caja'), ('Ravioles de Espinaca, Ricota y Nuez', 'plancha'),
  ('Tagliatelle al Huevo de Campo', 'paquete'), ('Salsa Pomodoro Casera de la Nonna', 'pote'),
  ('Tarta Casera de Jamón Natural y Queso', 'tarta'), ('Lasagna Bolognesa Lista para Hornear', 'bandeja'),
  ('Tarta Tradicional Italiana de Ricota', 'tarta'), ('Torta Marquise con Dulce de Leche y Frutos Rojos', 'torta')
) as x(nombre, unidad) where productos.nombre = x.nombre and productos.unidad = 'unidad';

-- Recetas: (producto, rinde, [ingrediente, cantidad]...)
with datos(producto, rinde, ing) as (values
  ('Sorrentinos de Ternera Braseada y Albahaca', 8, '[["Harina 0000",2.4],["Huevos",10],["Carne de ternera",2.5],["Muzzarella",1.2],["Albahaca fresca",0.1]]'::jsonb),
  ('Ravioles de Espinaca, Ricota y Nuez', 10, '[["Harina 0000",3],["Huevos",12],["Ricota",2.5],["Espinaca",1.5],["Nueces",0.4]]'),
  ('Tagliatelle al Huevo de Campo', 12, '[["Sémola",3],["Harina 0000",1.5],["Huevos",14]]'),
  ('Salsa Pomodoro Casera de la Nonna', 15, '[["Tomate triturado",7],["Aceite de oliva",0.5],["Albahaca fresca",0.15]]'),
  ('Tarta Casera de Jamón Natural y Queso', 4, '[["Harina 0000",1.2],["Manteca",0.6],["Huevos",8],["Jamón cocido",1],["Muzzarella",1],["Crema de leche",0.4]]'),
  ('Lasagna Bolognesa Lista para Hornear', 3, '[["Harina 0000",1.5],["Huevos",9],["Carne de ternera",1.5],["Jamón cocido",0.5],["Muzzarella",0.8],["Tomate triturado",1.5]]'),
  ('Tarta Tradicional Italiana de Ricota', 3, '[["Harina 0000",1],["Manteca",0.5],["Azúcar",0.6],["Ricota",2.5],["Huevos",9],["Limón",6]]'),
  ('Torta Marquise con Dulce de Leche y Frutos Rojos', 2, '[["Chocolate semiamargo",1],["Manteca",0.5],["Azúcar",0.8],["Huevos",10],["Dulce de leche repostero",1],["Crema de leche",1],["Frutos rojos",0.4]]')
),
nuevas as (
  insert into recetas (producto_id, rinde)
  select p.id, d.rinde from datos d join productos p on p.nombre = d.producto
   where not exists (select 1 from recetas r where r.producto_id = p.id)
  returning id, producto_id
)
insert into receta_ingredientes (receta_id, insumo_id, cantidad)
select n.id, i.id, (e ->> 1)::numeric
  from nuevas n
  join productos p on p.id = n.producto_id
  join datos d on d.producto = p.nombre
  cross join jsonb_array_elements(d.ing) e
  join insumos i on i.nombre = e ->> 0;
