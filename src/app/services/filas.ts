/**
 * Pasa las filas tal como vienen de Supabase al formato que usan las pantallas.
 * Lo usan DatosService (lo de estos días) y HistorialService (un período del historial).
 */
import { SupabaseClient } from '@supabase/supabase-js';
import { Evento, EventoCobro, EventoVenta, MedioId, Rol } from '../core/models';

export interface FilaPago {
  id: string;
  creado: string;
  medio: MedioId;
  base: number;
  monto: number;
  es_saldo: boolean;
  rol: Rol;
}
export interface FilaVenta {
  id: string;
  creada: string;
  rol: Rol;
  origen: 'local' | 'web';
  descuento_pct: number;
  subtotal: number;
  total: number;
  saldo: number;
  cliente: string | null;
  saldada: string | null;
  anulada: string | null;
  anulada_rol: Rol | null;
  motivo_anulacion: string | null;
  venta_items: { producto_id: string | null; nombre: string; cantidad: number; precio: number; costo_unitario: number }[];
  pagos: FilaPago[];
}
export type Fila = Record<string, unknown>;

export const ms = (s: unknown) => (s ? new Date(String(s)).getTime() : 0);
export const num = (x: unknown) => Number(x ?? 0);

export const COLUMNAS_VENTA = '*,venta_items(*),pagos(*)';

/** Una venta de la base → evento 'venta'. */
export function aVenta(v: FilaVenta): EventoVenta {
  const pagos = v.pagos.filter((p) => !p.es_saldo).map((p) => ({ medio: p.medio, base: num(p.base), monto: num(p.monto) }));
  return {
    tipo: 'venta',
    id: v.id,
    t: ms(v.creada),
    user: v.rol,
    origen: v.origen,
    medio: pagos[0]?.medio ?? 'efectivo',
    desc: num(v.descuento_pct),
    sub: num(v.subtotal),
    total: num(v.total),
    pagos,
    saldo: num(v.saldo) || undefined,
    cliente: v.cliente ?? undefined,
    saldada: v.saldada ? ms(v.saldada) : undefined,
    anulada: v.anulada ? { t: ms(v.anulada), user: v.anulada_rol, motivo: v.motivo_anulacion ?? '' } : undefined,
    items: v.venta_items.map((i) => ({
      pid: i.producto_id ?? '',
      nombre: i.nombre,
      cant: i.cantidad,
      precio: num(i.precio),
      costoU: num(i.costo_unitario),
    })),
  };
}

/** El pago del saldo de una seña → evento 'cobro'. */
export const aCobro = (p: FilaPago, venta: { id: string; cliente: string | null }): EventoCobro => ({
  tipo: 'cobro',
  id: p.id,
  t: ms(p.creado),
  ref: venta.id,
  cliente: venta.cliente ?? '',
  user: p.rol,
  pagos: [{ medio: p.medio, base: num(p.base), monto: num(p.monto) }],
  extra: num(p.monto) - num(p.base),
});

export const aProd = (p: Fila): Evento => ({
  tipo: 'prod',
  t: ms(p['creada']),
  rec: String(p['receta_id'] ?? ''),
  prod: String(p['producto_id'] ?? ''),
  ins: p['insumo_id'] ? String(p['insumo_id']) : undefined,
  nombre: String(p['nombre']),
  unidades: num(p['unidades']),
  esperado: p['esperado'] == null ? undefined : num(p['esperado']),
  remanente: num(p['remanente']) || undefined,
  costo: num(p['costo']),
});
export const aCompra = (c: Fila): Evento => ({
  tipo: 'compra',
  t: ms(c['creada']),
  ins: String(c['insumo_id'] ?? ''),
  nombre: String(c['nombre']),
  unidad: String(c['unidad']),
  cant: num(c['cantidad']),
  monto: num(c['monto']),
});
export const aImprevisto = (i: Fila): Evento => ({
  tipo: 'imprevisto',
  t: ms(i['creada']),
  ins: String(i['insumo_id'] ?? ''),
  nombre: String(i['nombre']),
  unidad: String(i['unidad']),
  cant: num(i['cantidad']),
  costo: num(i['costo']),
  motivo: String(i['motivo'] ?? ''),
});
export const aMerma = (b: Fila): Evento => ({
  tipo: 'merma',
  t: ms(b['creada']),
  prod: String(b['producto_id'] ?? ''),
  nombre: String(b['nombre']),
  cant: num(b['cantidad']),
  costo: num(b['costo']),
  motivo: String(b['motivo'] ?? ''),
});

/** Ventas (y sus cobros de saldo) → eventos. Los cobros solo si caen en [desde, hasta). */
export function eventosDeVentas(ventas: FilaVenta[], desde = -Infinity, hasta = Infinity): Evento[] {
  const E: Evento[] = [];
  for (const v of ventas) {
    if (ms(v.creada) >= desde && ms(v.creada) < hasta) E.push(aVenta(v));
    for (const p of v.pagos.filter((x) => x.es_saldo)) {
      const c = aCobro(p, v);
      if (c.t >= desde && c.t < hasta) E.push(c);
    }
  }
  return E;
}

/**
 * Lee una consulta entera de a 1000 filas (Supabase devuelve como mucho 1000 por vez).
 * `filtrar` agrega condiciones a la consulta (fechas, etc.).
 */
export async function leerTodo<T>(
  sb: SupabaseClient,
  tabla: string,
  columnas: string,
  orden: string,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- el tipo de las consultas de supabase-js es muy largo de escribir
  opciones: { asc?: boolean; limite?: number; filtrar?: (q: any) => any } = {},
): Promise<T[]> {
  const { asc = true, limite = Infinity, filtrar = (q) => q } = opciones;
  const filas: T[] = [];
  for (let desde = 0; filas.length < limite; desde += 1000) {
    const { data, error } = await filtrar(sb.from(tabla).select(columnas))
      .order(orden, { ascending: asc })
      .range(desde, desde + 999);
    if (error) throw error;
    filas.push(...(data as T[]));
    if (!data || data.length < 1000) break;
  }
  return filas.slice(0, limite);
}
