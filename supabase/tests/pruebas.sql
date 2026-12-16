-- Pruebas automáticas de la base. Arman sus propios datos y cortan en el primer error.
-- Se corren con ./correr.sh (crea una base local nueva; nunca toca la de verdad).
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

-- ---------- Ayudas ----------
create schema pruebas;
create function pruebas.ok(etiqueta text, cumple boolean) returns void language plpgsql as $$
begin
  if cumple is not true then raise exception 'FALLA: %', etiqueta; end if;
  raise notice 'ok  %', etiqueta;
end $$;
-- Devuelve true si la sentencia da error (por ejemplo, por falta de permiso)
create function pruebas.falla(sentencia text) returns boolean language plpgsql as $$
begin
  execute sentencia;
  return false;
exception when others then
  return true;
end $$;
grant usage on schema pruebas to anon, authenticated;
grant execute on all functions in schema pruebas to anon, authenticated;
set client_min_messages = notice;

insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 'local@casarecce'),
  ('22222222-2222-2222-2222-222222222222', 'otro@x');
insert into caja_cuentas (user_id) values ('11111111-1111-1111-1111-111111111111');

-- ---------- Plata en pesos enteros ----------
select pruebas.ok('tarjeta suma 10 %', con_recargo(8400, 'tarjeta') = 9240);
select pruebas.ok('sacar el recargo', sin_recargo(9240, 'tarjeta') = 8400);
select pruebas.ok('efectivo sin recargo', con_recargo(8400, 'efectivo') = 8400);

-- ---------- Quién puede entrar ----------
set role anon;
select pruebas.ok('anon no puede entrar', pruebas.falla($q$ select entrar_caja('dueno', '1234') $q$));
select pruebas.ok('la web pública ve los productos', not pruebas.falla($q$ select count(*) from productos $q$));
reset role;

set role authenticated;
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
select pruebas.ok('cuenta no habilitada', entrar_caja('dueno', '1234') ->> 'motivo' = 'cuenta_no_habilitada');
select pruebas.ok('cuenta no habilitada no ve ventas', (select count(*) from ventas) = 0);

set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select pruebas.ok('clave mal', entrar_caja('dueno', '9999') ->> 'motivo' = 'clave_incorrecta');
select pruebas.ok('dueño entra', (entrar_caja('dueno', '1234') ->> 'ok')::boolean);
select pruebas.ok('rol dueño', rol_caja() = 'dueno');

-- ---------- Dueño: mercadería, receta, producción ----------
select crear_insumo('Harina', 'kg', 10, 10000, 2) as iid \gset
select pruebas.ok('insumo creado', (select stock from insumos where id = :'iid') = 10);
select guardar_receta(jsonb_build_object('nombre', 'Ñoquis', 'precio', 6000, 'unidad', 'bandeja', 'rinde', 6,
  'ing', jsonb_build_array(jsonb_build_object('insumo_id', :'iid', 'cantidad', 1)))) as rid \gset
select producto_id as pid from recetas where id = :'rid' \gset
update productos set dias_vencimiento = 2 where id = :'pid';
select pruebas.ok('compra', (registrar_compra(:'iid', 10, 15000) ->> 'ok')::boolean);
select pruebas.ok('compra suma stock', (select stock from insumos where id = :'iid') = 20);
select pruebas.ok('sin iniciar el día no se produce', registrar_produccion(jsonb_build_array(jsonb_build_object('receta_id', :'rid', 'unidades', 1))) ->> 'motivo' = 'sin_jornada');
select iniciar_produccion() ->> 'ok' as ini \gset
select pruebas.ok('iniciar producción', :'ini'::boolean and jornada_abierta() is not null);
select pruebas.ok('producción', (registrar_produccion(jsonb_build_array(jsonb_build_object('receta_id', :'rid', 'unidades', 12))) ->> 'unidades')::int = 12);
select pruebas.ok('producción gasta harina', (select stock from insumos where id = :'iid') = 18);
select pruebas.ok('producción que no alcanza', registrar_produccion(jsonb_build_array(jsonb_build_object('receta_id', :'rid', 'unidades', 5000))) ->> 'motivo' = 'no_alcanza');
select pruebas.ok('stock del producto', (select stock from productos where id = :'pid') = 12);
select pruebas.ok('por vencer', por_vencer(5)::text like '%Ñoquis%');
select pruebas.ok('imprevisto', (registrar_imprevisto(:'iid', 0.5, 'Se cayó') ->> 'ok')::boolean);

-- Preparaciones propias: la masa se hace con harina y los ravioles con masa
select guardar_receta(jsonb_build_object('tipo', 'preparacion', 'nombre', 'Masa', 'unidad', 'kg', 'rinde', 2,
  'ing', jsonb_build_array(jsonb_build_object('insumo_id', :'iid', 'cantidad', 1)))) as rmasa \gset
select insumo_id as masa from recetas where id = :'rmasa' \gset
select pruebas.ok('la masa queda como mercadería', (select unidad from insumos where id = :'masa') = 'kg');
select guardar_receta(jsonb_build_object('nombre', 'Ravioles', 'rinde', 10, 'unidad', 'caja',
  'ing', jsonb_build_array(jsonb_build_object('insumo_id', :'masa', 'cantidad', 1)))) as rrav \gset
select producto_id as prav from recetas where id = :'rrav' \gset
select pruebas.ok('producto sin precio no sale en la web', (select not en_web and precio = 0 from productos where id = :'prav'));
set role anon;
select pruebas.ok('la web no ve el producto oculto', (select count(*) from productos where id = :'prav') = 0);
set role authenticated;
select stock as harina_antes from insumos where id = :'iid' \gset
select registrar_produccion(jsonb_build_array(jsonb_build_object('receta_id', :'rrav', 'unidades', 20))) as rprod \gset
select pruebas.ok('sin masa, se prepara en el momento', (:'rprod'::jsonb -> 'preparado' -> 0 ->> 'cantidad')::numeric = 2);
select pruebas.ok('la masa gasta harina', (select stock from insumos where id = :'iid') = :harina_antes - 1);
select pruebas.ok('la masa hecha en el momento no queda en stock', (select stock from insumos where id = :'masa') = 0);
select pruebas.ok('ravioles en stock', (select stock from productos where id = :'prav') = 20);
select pruebas.ok('costo de los ravioles sale de la harina', (select costo from producciones where producto_id = :'prav') > 0);
select registrar_produccion(jsonb_build_array(jsonb_build_object('receta_id', :'rmasa', 'unidades', 1.5))) as rm \gset
select pruebas.ok('producir masa suma stock', (:'rm'::jsonb ->> 'ok')::boolean
  and (select stock from insumos where id = :'masa') = 1.5 and (select costo from insumos where id = :'masa') > 0);
select pruebas.ok('productos solo por unidad entera', registrar_produccion(jsonb_build_array(jsonb_build_object('receta_id', :'rrav', 'unidades', 1.5))) ->> 'motivo' = 'datos_invalidos');

-- Lo que dio la máquina y el remanente
select config_remanente(:'prav', 2, 'plancha') as cr \gset
select stock as rav_antes from productos where id = :'prav' \gset
select registrar_produccion(jsonb_build_array(jsonb_build_object('receta_id', :'rrav', 'unidades', 10, 'real', 9, 'remanente', 1))) as rmaq \gset
select pruebas.ok('entra lo que dio la máquina', (select stock from productos where id = :'prav') = :rav_antes + 9);
select pruebas.ok('se guarda lo esperado', exists (select 1 from producciones where producto_id = :'prav' and esperado = 10 and unidades = 9 and remanente = 1));
select pruebas.ok('remanente guardado', (select remanente from productos where id = :'prav') = 1);
select pruebas.ok('no arma caja sin remanente suficiente', armar_cajas(:'prav', 1) ->> 'motivo' = 'no_alcanza');
select registrar_produccion(jsonb_build_array(jsonb_build_object('receta_id', :'rrav', 'unidades', 1, 'real', 0, 'remanente', 1))) as rmaq2 \gset
select armar_cajas(:'prav', 1) ->> 'ok' as armo \gset
select pruebas.ok('arma una caja con 2 planchas', :'armo'::boolean
  and (select remanente from productos where id = :'prav') = 0 and (select stock from productos where id = :'prav') = :rav_antes + 10);
select pruebas.ok('se anota la mercadería usada', (select count(*) from jornada_consumos) > 0);
select registrar_imprevisto(:'masa', 0.1, 'Se tiró masa') ->> 'ok' as imp \gset
select pruebas.ok('el imprevisto queda en la jornada', :'imp'::boolean
  and exists (select 1 from imprevistos where jornada_id is not null));
select terminar_produccion('Todo bien') ->> 'ok' as fin \gset
select pruebas.ok('terminar producción', :'fin'::boolean and jornada_abierta() is null);
select pruebas.ok('resumen del día', (select jsonb_array_length(resumen_jornada(id) -> 'producido') from jornadas limit 1) > 0);
select pruebas.ok('terminada, no se produce', registrar_produccion(jsonb_build_array(jsonb_build_object('receta_id', :'rid', 'unidades', 1))) ->> 'motivo' = 'sin_jornada');
select iniciar_produccion() ->> 'ok' as reab \gset
select pruebas.ok('se puede reabrir', :'reab'::boolean and (select count(*) from jornadas) = 1);
select pruebas.ok('nadie escribe jornadas a mano', pruebas.falla($q$ insert into jornadas (dia) values ('2020-01-01') $q$));

select pruebas.ok('baja', (dar_baja(:'pid', 1, 'Se rompió') ->> 'ok')::boolean);
select pruebas.ok('dueño lee auditoría', (select count(*) from auditoria) > 0);
select pruebas.ok('totales', totales(dia_ar(now()), dia_ar(now()) + 1) is not null);
select pruebas.ok('borrar ejemplo sin ejemplo', borrar_datos_ejemplo() is not null);
-- Mercadería real con nombre de ejemplo (cargada mucho después) no se borra
insert into insumos (nombre, unidad, created_at) values ('Harina 0000', 'kg', now() - interval '2 days'), ('Manteca', 'kg', now());
select borrar_datos_ejemplo() ->> 'insumos' as be \gset
select pruebas.ok('borrar ejemplo respeta la mercadería real',
  :'be'::int = 1
  and exists (select 1 from insumos where nombre = 'Manteca') and not exists (select 1 from insumos where nombre = 'Harina 0000'));

-- WhatsApp
select pruebas.ok('número mal', guardar_whatsapp('12', '', true) ->> 'motivo' = 'numero_invalido');
select pruebas.ok('guardar número', (guardar_whatsapp('3815550000', '', true) ->> 'ok')::boolean);
select pruebas.ok('falta la clave', enviar_resumen_whatsapp(true) ->> 'motivo' = 'falta_configurar');
select pruebas.ok('guardar clave', (guardar_whatsapp('3815550000', 'clave-prueba', true) ->> 'ok')::boolean);
select pruebas.ok('clave vacía no borra', (guardar_whatsapp('3815550000', '', true) ->> 'ok')::boolean);
select pruebas.ok('mandar prueba', (enviar_resumen_whatsapp(true) ->> 'ok')::boolean);
select pruebas.ok('config sin mostrar clave', not (whatsapp_config() ? 'apikey') and (whatsapp_config() ->> 'tiene_clave')::boolean);

-- ---------- Cajero ----------
select salir_caja();
select pruebas.ok('cajero entra', (entrar_caja('cajero', '0000') ->> 'ok')::boolean);

select registrar_venta(jsonb_build_object('id', 'aaaaaaaa-0000-0000-0000-000000000001',
  'items', jsonb_build_array(jsonb_build_object('producto_id', :'pid', 'cantidad', 2)), 'medio', 'tarjeta')) as r \gset
select pruebas.ok('venta con tarjeta en pesos enteros', (:'r'::jsonb ->> 'total')::numeric = 13200);
select pruebas.ok('venta repetida no descuenta dos veces',
  (registrar_venta(jsonb_build_object('id', 'aaaaaaaa-0000-0000-0000-000000000001',
    'items', jsonb_build_array(jsonb_build_object('producto_id', :'pid', 'cantidad', 2)), 'medio', 'tarjeta')) ->> 'repetida')::boolean
  and (select stock from productos where id = :'pid') = 9);
select pruebas.ok('descuento sin clave', registrar_venta(jsonb_build_object('items', jsonb_build_array(jsonb_build_object('producto_id', :'pid', 'cantidad', 1)), 'medio', 'efectivo', 'descuento_pct', 10)) ->> 'motivo' = 'descuento_sin_autorizacion');
-- Pedidos de la web: reservan el stock y la caja los cobra sin descontar dos veces
select stock as st0 from productos where id = :'pid' \gset
select registrar_pedido(jsonb_build_object('nombre', 'Web Prueba', 'whatsapp', '3815550000', 'total', 12000, 'entrega', 'Retiro', 'pago', 'Efectivo',
  'items', jsonb_build_array(jsonb_build_object('producto_id', :'pid', 'nombre', 'Ñoquis', 'cantidad', 2, 'precio', 6000)))) as rp \gset
select id as ped from pedidos where nombre = 'Web Prueba' \gset
select pruebas.ok('el pedido web reserva stock', (:'rp'::jsonb ->> 'ok')::boolean
  and (select stock from productos where id = :'pid') = :st0 - 2 and (select reservado from pedidos where id = :'ped'));
select registrar_venta(jsonb_build_object('items', jsonb_build_array(jsonb_build_object('producto_id', :'pid', 'cantidad', 2)),
  'medio', 'efectivo', 'origen', 'web', 'pedido_id', :'ped')) as rv \gset
select pruebas.ok('cobrar el pedido web no descuenta dos veces', (:'rv'::jsonb ->> 'ok')::boolean
  and (select stock from productos where id = :'pid') = :st0 - 2
  and (select estado = 'entregado' and not reservado from pedidos where id = :'ped'));
select registrar_pedido(jsonb_build_object('nombre', 'Web Cancela', 'whatsapp', '3815550001', 'total', 6000, 'entrega', 'Retiro', 'pago', 'Efectivo',
  'items', jsonb_build_array(jsonb_build_object('nombre', 'Ñoquis', 'cantidad', 1, 'precio', 6000)))) as rp2 \gset
select id as ped2 from pedidos where nombre = 'Web Cancela' \gset
select pruebas.ok('reserva por nombre (web vieja)', (select stock from productos where id = :'pid') = :st0 - 3);
update pedidos set estado = 'cancelado' where id = :'ped2';
select pruebas.ok('cancelar el pedido devuelve el stock', (select stock from productos where id = :'pid') = :st0 - 2
  and not (select reservado from pedidos where id = :'ped2'));
select pruebas.ok('no se pide más de lo que hay', (registrar_pedido(jsonb_build_object('nombre', 'Web Mucho', 'whatsapp', '3815550002', 'total', 6000, 'entrega', 'Retiro', 'pago', 'Efectivo',
  'items', jsonb_build_array(jsonb_build_object('producto_id', :'pid', 'cantidad', 999, 'precio', 6000)))) -> 'faltan') ->> 0 is not null);
update pedidos set estado = 'cancelado' where nombre = 'Web Mucho';
select pruebas.ok('cancelar devuelve lo reservado', (select stock from productos where id = :'pid') = :st0 - 2);
select registrar_pedido(jsonb_build_object('nombre', 'Web Deshace', 'whatsapp', '3815550003', 'total', 6000, 'entrega', 'Retiro', 'pago', 'Efectivo',
  'items', jsonb_build_array(jsonb_build_object('producto_id', :'pid', 'cantidad', 1, 'precio', 6000)))) as rp3 \gset
select id as ped3 from pedidos where nombre = 'Web Deshace' \gset
select registrar_venta(jsonb_build_object('items', jsonb_build_array(jsonb_build_object('producto_id', :'pid', 'cantidad', 1)),
  'medio', 'efectivo', 'origen', 'web', 'pedido_id', :'ped3')) ->> 'id' as v3 \gset
select deshacer_venta(:'v3') as dv \gset
select pruebas.ok('deshacer la venta deja el pedido web para cobrar', (:'dv'::jsonb ->> 'ok')::boolean
  and (select estado from pedidos where id = :'ped3') = 'confirmado' and (select stock from productos where id = :'pid') = :st0 - 2);
select pruebas.ok('descuento con clave mal', registrar_venta(jsonb_build_object('items', jsonb_build_array(jsonb_build_object('producto_id', :'pid', 'cantidad', 1)), 'medio', 'efectivo', 'descuento_pct', 10, 'pin_dueno', '9999')) ->> 'motivo' = 'descuento_sin_autorizacion');
select pruebas.ok('descuento con clave', (registrar_venta(jsonb_build_object('items', jsonb_build_array(jsonb_build_object('producto_id', :'pid', 'cantidad', 1)), 'medio', 'efectivo', 'descuento_pct', 10, 'pin_dueno', '1234')) ->> 'total')::numeric = 5400);
select pruebas.ok('sin stock', registrar_venta(jsonb_build_object('items', jsonb_build_array(jsonb_build_object('producto_id', :'pid', 'cantidad', 999)), 'medio', 'efectivo')) ->> 'motivo' = 'sin_stock');

select registrar_venta(jsonb_build_object('items', jsonb_build_array(jsonb_build_object('producto_id', :'pid', 'cantidad', 1)), 'medio', 'efectivo', 'sena', jsonb_build_object('cliente', 'María', 'abona', 3000))) ->> 'id' as sena \gset
select pruebas.ok('seña deja saldo', (select saldo from ventas where id = :'sena') = 3000);
select pruebas.ok('cobrar saldo', (cobrar_saldo(:'sena', 'efectivo') ->> 'monto')::numeric = 3000);

-- Deshacer
select registrar_venta(jsonb_build_object('items', jsonb_build_array(jsonb_build_object('producto_id', :'pid', 'cantidad', 1)), 'medio', 'efectivo')) ->> 'id' as d1 \gset
select stock as antes from productos where id = :'pid' \gset
select pruebas.ok('deshacer al momento', (deshacer_venta(:'d1') ->> 'ok')::boolean);
select pruebas.ok('deshacer devuelve stock', (select stock from productos where id = :'pid') = :antes + 1);
select registrar_venta(jsonb_build_object('items', jsonb_build_array(jsonb_build_object('producto_id', :'pid', 'cantidad', 1)), 'medio', 'efectivo')) ->> 'id' as d2 \gset
reset role;
update ventas set creada = now() - interval '2 minutes' where id = :'d2';
set role authenticated;
select pruebas.ok('deshacer tarde', deshacer_venta(:'d2') ->> 'motivo' = 'ya_no_se_puede_deshacer');
select pruebas.ok('anular sin clave', anular_venta(:'d2', 'error') ->> 'motivo' = 'necesita_dueno');
select pruebas.ok('anular con clave', (anular_venta(:'d2', 'error', '1234') ->> 'ok')::boolean);

-- Lo que el cajero no puede hacer
update ventas set total = 1;
select pruebas.ok('cajero no edita ventas', (select min(total) from ventas) > 1);
update productos set precio = 1;
select pruebas.ok('cajero no cambia precios', (select precio from productos where id = :'pid') = 6000);
select pruebas.ok('cajero no inserta ventas', pruebas.falla($q$ insert into ventas (rol, subtotal, total) values ('cajero', 1, 1) $q$));
select pruebas.ok('cajero no compra', pruebas.falla($q$ select registrar_compra(null, 1, 1) $q$));
select pruebas.ok('cajero no cambia claves', pruebas.falla($q$ select cambiar_pin('cajero', '5555') $q$));
select pruebas.ok('cajero no ve WhatsApp', pruebas.falla($q$ select whatsapp_config() $q$));
select pruebas.ok('cajero no hace respaldo', pruebas.falla($q$ select hacer_respaldo() $q$));
select pruebas.ok('nadie lee la tabla de WhatsApp', pruebas.falla($q$ select * from caja_whatsapp $q$));
select pruebas.ok('cajero no lee auditoría', (select count(*) from auditoria) = 0);
select pruebas.ok('cajero no ve las jornadas', (select count(*) from jornadas) = 0);
select pruebas.ok('cajero no inicia producción', pruebas.falla($q$ select iniciar_produccion() $q$));
select pruebas.ok('cajero ve por vencer', por_vencer(5) is not null);
select pruebas.ok('no se vende un producto sin precio', registrar_venta(jsonb_build_object('items', jsonb_build_array(jsonb_build_object('producto_id', :'prav', 'cantidad', 1)), 'medio', 'efectivo')) ->> 'motivo' = 'sin_precio');

-- Retiros de efectivo
reset role;
delete from limite_intentos; -- las claves del dueño de arriba cuentan para el límite de intentos
set role authenticated;
select pruebas.ok('retiro sin clave del dueño', registrar_retiro(20000, 'Turno mañana') ->> 'motivo' = 'necesita_dueno');
select pruebas.ok('retiro con decimales', registrar_retiro(100.5, 'x', '1234') ->> 'motivo' = 'datos_invalidos');
select registrar_retiro(20000, 'Turno mañana', '1234') ->> 'id' as ret1 \gset
select pruebas.ok('retiro con clave', :'ret1' <> '');
select registrar_retiro(5000, 'Me equivoqué', '1234') ->> 'id' as ret2 \gset
select pruebas.ok('anular retiro', (anular_retiro(:'ret2', '1234') ->> 'ok')::boolean);
select pruebas.ok('cajero ve los retiros', (select count(*) from retiros) = 2);
select pruebas.ok('cajero no escribe retiros a mano', pruebas.falla($q$ insert into retiros (monto, rol) values (1, 'cajero') $q$));

-- ---------- Cierres ----------
reset role;
update ventas set creada = now() - interval '2 days' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
update pagos set creado = now() - interval '2 days' where venta_id = 'aaaaaaaa-0000-0000-0000-000000000001';
set role authenticated;
select pruebas.ok('cierra días pendientes', (cerrar_pendientes() ->> 'dias')::int >= 1);
select pruebas.ok('no cierra dos veces', (cerrar_pendientes() ->> 'dias')::int = 0);
select pruebas.ok('no se anula un día cerrado', anular_venta('aaaaaaaa-0000-0000-0000-000000000001', 'x', '1234') ->> 'motivo' = 'dia_cerrado');

-- Venta sin internet de un día ya cerrado: entra hoy, y el stock no queda negativo
select pruebas.ok('sin internet, día cerrado',
  dia_ar((registrar_venta(jsonb_build_object('id', 'aaaaaaaa-0000-0000-0000-000000000002', 'sin_conexion', true,
    'creada', (now() - interval '2 days')::text,
    'items', jsonb_build_array(jsonb_build_object('producto_id', :'pid', 'cantidad', 500)), 'medio', 'efectivo')) ->> 'creada')::timestamptz) = dia_ar(now()));
select pruebas.ok('stock nunca negativo', (select stock from productos where id = :'pid') = 0);

-- Fuerza bruta (al final, porque bloquea la cuenta un rato)
select pruebas.ok('bloqueo por intentos',
  (select bool_or(entrar_caja('cajero', '1111') ->> 'motivo' = 'demasiados_intentos') from generate_series(1, 12)));
reset role;
reset request.jwt.claim.sub;

-- ---------- Tareas del servidor ----------
select pruebas.ok('respaldo', (hacer_respaldo() ->> 'tablas')::int = 27);
select pruebas.ok('totales con retiros', (totales_periodo(dia_ar(now()), dia_ar(now()) + 1) ->> 'retiros')::numeric = 20000);
select pruebas.ok('respaldo sin claves', not exists (select 1 from respaldos where datos ? 'caja_pines' or datos ? 'caja_whatsapp'));
select pruebas.ok('número guardado con 549', (select numero from caja_whatsapp where id = 1) = '5493815550000');
select pruebas.ok('solo pesos enteros', pruebas.falla($q$ update ventas set total = 10.5 where id = 'aaaaaaaa-0000-0000-0000-000000000002' $q$));
select pruebas.ok('relojes programados', (select count(*) from cron.job where jobname like 'caja-%') = 4);

\warn 'TODAS LAS PRUEBAS DE LA BASE PASARON'
