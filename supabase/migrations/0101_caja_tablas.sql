-- =====================================================================
-- CASARECCE CAJA · 0101 · Tablas
-- Se agrega al MISMO proyecto de Supabase que la web.
-- No se toca ninguna tabla de la web, salvo sumar la columna "unidad" a productos.
-- Las fechas "del día" se cuentan con la hora de Tucumán (UTC-3).
-- =====================================================================

-- Productos (ya existe, la usa la web): cómo se vende cada uno (caja, pote, torta…)
alter table productos add column if not exists unidad text not null default 'unidad';

-- Día argentino de un momento (para agrupar ventas por día, cierres, etc.)
create or replace function dia_ar(t timestamptz) returns date
language sql immutable as $$ select (t at time zone 'America/Argentina/Tucuman')::date $$;

-- ---------- Mercadería para cocinar ----------
create table if not exists insumos (
  id uuid primary key default gen_random_uuid(),
  nombre text not null check (length(trim(nombre)) between 1 and 120),
  unidad text not null check (unidad in ('kg', 'l', 'u')),
  stock numeric(12,3) not null default 0 check (stock >= 0),
  costo numeric(12,2) not null default 0 check (costo >= 0),   -- lo que cuesta 1 kg, 1 litro o 1 unidad
  minimo numeric(12,3) not null default 0 check (minimo >= 0),  -- avisar cuando quede menos
  created_at timestamptz not null default now()
);

-- ---------- Recetas ----------
create table if not exists recetas (
  id uuid primary key default gen_random_uuid(),
  producto_id uuid not null unique references productos(id) on delete cascade,
  rinde int not null check (rinde > 0),                          -- unidades que salen de una tanda
  created_at timestamptz not null default now()
);
create table if not exists receta_ingredientes (
  receta_id uuid not null references recetas(id) on delete cascade,
  insumo_id uuid not null references insumos(id) on delete restrict, -- no se puede borrar mercadería usada en una receta
  cantidad numeric(12,3) not null check (cantidad > 0),
  primary key (receta_id, insumo_id)
);

-- ---------- Ventas ----------
create table if not exists ventas (
  id uuid primary key default gen_random_uuid(),
  creada timestamptz not null default now(),
  rol text not null check (rol in ('dueno', 'cajero')),
  origen text not null default 'local' check (origen in ('local', 'web')),
  pedido_id uuid references pedidos(id) on delete set null,      -- si vino de un pedido de la web
  descuento_pct numeric(5,2) not null default 0 check (descuento_pct between 0 and 100),
  subtotal numeric(12,2) not null check (subtotal >= 0),         -- precios sin descuento ni recargo
  total numeric(12,2) not null check (total >= 0),               -- lo que vale la venta completa
  saldo numeric(12,2) not null default 0 check (saldo >= 0),     -- lo que falta cobrar (seña)
  cliente text,                                                  -- nombre, si dejó seña
  saldada timestamptz,                                           -- cuándo terminó de pagar
  anulada timestamptz,
  anulada_rol text check (anulada_rol in ('dueno', 'cajero')),
  motivo_anulacion text
);
create index if not exists ventas_creada_idx on ventas (creada desc);
create index if not exists ventas_pendientes_idx on ventas (saldo) where saldo > 0 and saldada is null and anulada is null;

create table if not exists venta_items (
  id uuid primary key default gen_random_uuid(),
  venta_id uuid not null references ventas(id) on delete cascade,
  producto_id uuid references productos(id) on delete set null,
  nombre text not null,                                          -- se guarda por si después se borra el producto
  cantidad int not null check (cantidad > 0),
  precio numeric(12,2) not null check (precio >= 0),             -- precio de 1 al momento de vender
  costo_unitario numeric(12,2) not null default 0                -- lo que costaba fabricar 1 en ese momento
);
create index if not exists venta_items_venta_idx on venta_items (venta_id);

-- Cada pago de una venta (puede haber 2 si paga con dos medios, y otro cuando cobra el saldo)
create table if not exists pagos (
  id uuid primary key default gen_random_uuid(),
  venta_id uuid not null references ventas(id) on delete cascade,
  creado timestamptz not null default now(),
  medio text not null check (medio in ('efectivo', 'transferencia', 'qr', 'tarjeta')),
  base numeric(12,2) not null check (base >= 0),                 -- lo que cubre de la venta, sin recargo
  monto numeric(12,2) not null check (monto >= 0),               -- lo que pagó (con recargo si es tarjeta)
  es_saldo boolean not null default false,                       -- true = cobro del saldo de una seña
  rol text not null check (rol in ('dueno', 'cajero'))
);
create index if not exists pagos_venta_idx on pagos (venta_id);
create index if not exists pagos_creado_idx on pagos (creado desc);

-- ---------- Producción, compras, imprevistos y bajas ----------
create table if not exists producciones (
  id uuid primary key default gen_random_uuid(),
  creada timestamptz not null default now(),
  receta_id uuid references recetas(id) on delete set null,
  producto_id uuid references productos(id) on delete set null,
  nombre text not null,
  unidades int not null check (unidades > 0),
  costo numeric(12,2) not null check (costo >= 0)
);
create index if not exists producciones_creada_idx on producciones (creada desc);

create table if not exists compras (
  id uuid primary key default gen_random_uuid(),
  creada timestamptz not null default now(),
  insumo_id uuid references insumos(id) on delete set null,
  nombre text not null,
  unidad text not null,
  cantidad numeric(12,3) not null check (cantidad > 0),
  monto numeric(12,2) not null check (monto >= 0)
);
create index if not exists compras_creada_idx on compras (creada desc);

create table if not exists imprevistos (
  id uuid primary key default gen_random_uuid(),
  creada timestamptz not null default now(),
  insumo_id uuid references insumos(id) on delete set null,
  nombre text not null,
  unidad text not null,
  cantidad numeric(12,3) not null check (cantidad > 0),
  costo numeric(12,2) not null check (costo >= 0),
  motivo text not null
);
create index if not exists imprevistos_creada_idx on imprevistos (creada desc);

create table if not exists bajas (
  id uuid primary key default gen_random_uuid(),
  creada timestamptz not null default now(),
  producto_id uuid references productos(id) on delete set null,
  nombre text not null,
  cantidad int not null check (cantidad > 0),
  costo numeric(12,2) not null check (costo >= 0),
  motivo text not null
);
create index if not exists bajas_creada_idx on bajas (creada desc);

-- ---------- Caja del día ----------
create table if not exists fondos (                               -- con cuánta plata empieza la caja
  dia date primary key,
  monto numeric(12,2) not null check (monto >= 0),
  actualizado timestamptz not null default now()
);
create table if not exists arqueos (                              -- conteo del efectivo del cajón
  dia date primary key,
  contado numeric(12,2) not null,
  esperado numeric(12,2) not null,
  fondo numeric(12,2) not null,
  creado timestamptz not null default now(),
  rol text not null check (rol in ('dueno', 'cajero'))
);

-- ---------- Cierres automáticos ----------
create table if not exists cierres_dia (
  dia date primary key,
  cerrado timestamptz not null default now(),
  datos jsonb not null                                           -- totales del día (ventas, ganancia, por medio de pago…)
);
create table if not exists cierres_anio (
  anio int primary key,
  cerrado timestamptz not null default now(),
  datos jsonb not null,                                          -- totales del año y por mes
  stock jsonb                                                    -- foto del stock al cierre
);

-- ---------- Configuración y registro de acciones ----------
create table if not exists caja_config (
  id int primary key default 1 check (id = 1),                   -- una sola fila
  margen int not null default 40 check (margen between 1 and 90) -- ganancia mínima que se quiere en las recetas (%)
);
insert into caja_config (id) values (1) on conflict do nothing;

create table if not exists auditoria (
  id bigint generated always as identity primary key,
  creada timestamptz not null default now(),
  rol text,                                                      -- dueno / cajero / sistema
  accion text not null,
  detalle text not null default '',
  cat text not null default 'otro' check (cat in ('venta', 'anula', 'precio', 'stock', 'acceso', 'otro'))
);
create index if not exists auditoria_creada_idx on auditoria (creada desc);
