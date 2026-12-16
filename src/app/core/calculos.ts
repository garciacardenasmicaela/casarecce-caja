/**
 * Las cuentas del sistema, como funciones puras: reciben datos y devuelven un resultado,
 * sin leer ni cambiar nada de afuera. Así se pueden probar solas (ver test/).
 */
import { Evento, EventoCobro, EventoVenta, Insumo, MEDIOS, MedioId, Pago, PorMedio, Producto, Receta, Resumen, medio } from './models';
import { conRecargo, porcentaje, redondear, sinRecargo, sumar } from './utils/dinero';

// =====================================================================
// Venta en la caja
// =====================================================================

/** Lo que se está armando en la pantalla Caja. */
export interface VentaEnCurso {
  lineas: { pid: string; cant: number }[];
  medio: MedioId;
  desc: number; // descuento personal (%)
  descAbierto: boolean;
  paga: number | null; // con cuánto paga en efectivo
  mixto: boolean; // pagar con dos medios
  medio2: MedioId;
  monto1: number | null;
  sena: boolean; // deja una seña
  cliente: string;
  abona: number | null;
  web: boolean; // venta hecha por la web (WhatsApp)
  /** El pedido de la web que se está cobrando (su stock ya estaba reservado). */
  pedidoId?: string | null;
  pinDueno: string | null; // clave del dueño si autorizó un descuento (la vuelve a verificar la base)
}

export interface CalculoVenta {
  sub: number;
  desc: number;
  neto: number;
  rec: number;
  pagos: Pago[];
  saldo: number;
  ahora: number; // lo que se cobra ahora
  total: number;
  efectivo: number; // parte que se paga en efectivo
}

export const ventaNueva = (): VentaEnCurso => ({
  lineas: [],
  medio: 'efectivo',
  desc: 0,
  descAbierto: false,
  paga: null,
  mixto: false,
  medio2: 'transferencia',
  monto1: null,
  sena: false,
  cliente: '',
  abona: null,
  web: false,
  pedidoId: null,
  pinDueno: null,
});

/**
 * Todas las cuentas de una venta. Usa pesos y % enteros con la misma fórmula que la base
 * (registrar_venta), así lo que se ve en pantalla es exactamente lo que se guarda.
 */
export function calcularVenta(v: VentaEnCurso, precioDe: (pid: string) => number): CalculoVenta {
  const sub = sumar(v.lineas.map((l) => redondear(precioDe(l.pid)) * l.cant));
  const desc = porcentaje(sub, v.desc);
  const neto = sub - desc;
  const r1 = medio(v.medio).recargoPct;
  const lleno = conRecargo(neto, r1);
  let pagos: Pago[];
  let saldo = 0;
  if (v.mixto) {
    const r2 = medio(v.medio2).recargoPct;
    const x = Math.min(Math.max(redondear(v.monto1 || 0), 0), lleno);
    const b1 = Math.min(neto, sinRecargo(x, r1));
    const b2 = neto - b1;
    pagos = [
      { medio: v.medio, base: b1, monto: x },
      { medio: v.medio2, base: b2, monto: conRecargo(b2, r2) },
    ].filter((p) => p.monto > 0);
  } else if (v.sena) {
    const a = Math.min(Math.max(redondear(v.abona || 0), 0), lleno);
    const b1 = Math.min(neto, sinRecargo(a, r1));
    pagos = a > 0 ? [{ medio: v.medio, base: b1, monto: a }] : [];
    saldo = neto - b1;
  } else pagos = [{ medio: v.medio, base: neto, monto: lleno }];
  const ahora = sumar(pagos.map((p) => p.monto));
  return {
    sub,
    desc,
    neto,
    rec: sumar(pagos.map((p) => p.monto - p.base)),
    pagos,
    saldo,
    ahora,
    total: ahora + saldo,
    efectivo: sumar(pagos.filter((p) => p.medio === 'efectivo').map((p) => p.monto)),
  };
}

/** Falta completar algo de "Pagar con dos medios" o "Dejar seña". */
export function ventaIncompleta(v: VentaEnCurso, c: CalculoVenta): boolean {
  return (v.mixto && c.pagos.length < 2) || (v.sena && (!v.cliente.trim() || !(c.ahora > 0) || !(c.saldo > 0)));
}

/** Vuelto a dar. null si no paga en efectivo o todavía no dijo con cuánto paga. Negativo = le falta. */
export function vuelto(paga: number | null, c: CalculoVenta): number | null {
  return c.efectivo > 0 && paga != null ? redondear(paga) - c.efectivo : null;
}

// =====================================================================
// Pagos y totales
// =====================================================================

export const pagosDe = (e: EventoVenta | EventoCobro): Pago[] =>
  e.pagos.length || e.tipo === 'cobro' ? e.pagos : [{ medio: e.medio, base: e.total, monto: e.total }];

/** "Efectivo + Tarjeta" */
export const medioTxt = (e: EventoVenta | EventoCobro): string =>
  [...new Set(pagosDe(e).map((p) => MEDIOS.find((m) => m.id === p.medio)?.nombre ?? p.medio))].join(' + ');

/** Cuántas ventas y cuánta plata entró por cada medio. */
export function porMedioDe(ev: readonly Evento[]): Record<MedioId, PorMedio> {
  const r = Object.fromEntries(MEDIOS.map((m) => [m.id, { n: 0, m: 0 }])) as Record<MedioId, PorMedio>;
  for (const e of ev) {
    if (e.tipo === 'venta' && !e.anulada) {
      for (const k of new Set(pagosDe(e).map((p) => p.medio))) r[k].n++;
      for (const p of pagosDe(e)) r[p.medio].m += p.monto;
    } else if (e.tipo === 'cobro') {
      for (const p of e.pagos) {
        r[p.medio].m += p.monto;
        r[p.medio].n++;
      }
    }
  }
  return r;
}

/** Totales de una lista de movimientos (ventas, ganancia, compras…) y por producto. */
export function resumen(ev: readonly Evento[]): Resumen {
  const R: Resumen = {
    ventas: 0,
    nVentas: 0,
    web: 0,
    produccion: 0,
    imprevistos: 0,
    compras: 0,
    costoVendido: 0,
    pendiente: 0,
    ganancia: 0,
    porProd: {},
  };
  const pp = (id: string) => (R.porProd[id] ??= { fab: 0, costoFab: 0, vend: 0, ventas: 0, costoVend: 0 });
  for (const e of ev) {
    switch (e.tipo) {
      case 'venta': {
        if (e.anulada) break;
        R.ventas += e.total;
        R.nVentas++;
        if (e.origen === 'web') R.web += e.total;
        if ((e.saldo ?? 0) > 0 && !e.saldada) R.pendiente += e.saldo!;
        const f = e.sub ? e.total / e.sub : 1;
        for (const i of e.items) {
          const x = pp(i.pid);
          x.vend += i.cant;
          x.ventas += i.precio * i.cant * f;
          x.costoVend += i.costoU * i.cant;
          R.costoVendido += i.costoU * i.cant;
        }
        break;
      }
      case 'cobro':
        R.ventas += e.extra;
        break;
      case 'prod': {
        // Las preparaciones propias (masa, salsa…) no se suman: su costo ya está en lo que se fabrica con ellas
        if (e.ins) break;
        R.produccion += e.costo;
        const x = pp(e.prod);
        x.fab += e.unidades;
        x.costoFab += e.costo;
        break;
      }
      case 'compra':
        R.compras += e.monto;
        break;
      case 'imprevisto':
      case 'merma':
        R.imprevistos += e.costo;
        break;
    }
  }
  R.ganancia = R.ventas - R.costoVendido - R.imprevistos;
  return R;
}

// =====================================================================
// Costos, márgenes y lista de compras
// =====================================================================

/** Hasta cuántos niveles de "receta dentro de receta" se siguen (para no colgarse si alguien arma un círculo). */
const NIVELES = 6;

/**
 * Lo que cuesta 1 kg / l / unidad de una mercadería. Si es una preparación propia (tiene receta),
 * se calcula con su receta y los precios actuales de lo que lleva.
 */
export function costoInsumo(id: string, insumos: readonly Insumo[], recetas: readonly Receta[] = [], nivel = 0): number {
  const r = nivel < NIVELES ? recetas.find((x) => x.ins === id) : undefined;
  if (r) return costoUnidad(r, insumos, recetas, nivel + 1);
  return insumos.find((i) => i.id === id)?.costo ?? 0;
}

/** Cuánto cuesta una tanda de la receta con los costos actuales de la mercadería. */
export const costoTanda = (r: Receta, insumos: readonly Insumo[], recetas: readonly Receta[] = [], nivel = 0): number =>
  r.ing.reduce((s, [id, q]) => s + q * costoInsumo(id, insumos, recetas, nivel), 0);

/** Cuánto cuesta fabricar 1 unidad (o 1 kg / l de una preparación). */
export const costoUnidad = (r: Receta | undefined, insumos: readonly Insumo[], recetas: readonly Receta[] = [], nivel = 0): number =>
  r ? costoTanda(r, insumos, recetas, nivel) / r.rinde : 0;

/** Ganancia sobre el precio (0,4 = 40 %). */
export function margen(r: Receta, productos: readonly Producto[], insumos: readonly Insumo[], recetas: readonly Receta[] = []): number {
  const p = productos.find((x) => x.id === r.prod);
  return p?.precio ? (p.precio - costoUnidad(r, insumos, recetas)) / p.precio : 0;
}

/** Precio para llegar al margen pedido (%), redondeado para arriba a los $ 100. */
export const precioSugerido = (r: Receta, insumos: readonly Insumo[], margenPct: number, recetas: readonly Receta[] = []): number =>
  Math.ceil(costoUnidad(r, insumos, recetas) / (1 - margenPct / 100) / 100) * 100;

/** Lo que hace falta para una producción. */
export interface NecesidadProduccion {
  /** Mercadería que se usa del stock (insumoId → cantidad). */
  uso: Record<string, number>;
  /** Preparaciones propias que no alcanzan y se hacen en el momento (recetaId → kg / l / u). */
  preparar: Record<string, number>;
}

/**
 * Qué mercadería se usa para fabricar el plan. Si una preparación propia (masa, salsa…) no alcanza
 * con lo que hay en stock, se prepara en el momento con su receta. La base hace la misma cuenta.
 */
export function necesidades(
  plan: readonly [Receta, number][],
  insumos: readonly Insumo[],
  recetas: readonly Receta[],
): NecesidadProduccion {
  const uso: Record<string, number> = {};
  const preparar: Record<string, number> = {};
  const stock = (id: string) => insumos.find((i) => i.id === id)?.stock ?? 0;
  const pedir = (id: string, q: number, nivel: number): void => {
    const r = nivel < NIVELES ? recetas.find((x) => x.ins === id) : undefined;
    if (!r) {
      uso[id] = (uso[id] ?? 0) + q;
      return;
    }
    const usa = Math.min(q, Math.max(0, stock(id) - (uso[id] ?? 0)));
    if (usa > 0) uso[id] = (uso[id] ?? 0) + usa;
    const falta = q - usa;
    if (falta > 1e-9) {
      preparar[r.id] = (preparar[r.id] ?? 0) + falta;
      for (const [ing, c] of r.ing) pedir(ing, (c * falta) / r.rinde, nivel + 1);
    }
  };
  for (const [r, cant] of plan) if (cant > 0) for (const [ing, c] of r.ing) pedir(ing, (c * cant) / r.rinde, 1);
  return { uso, preparar };
}

/** true si alcanza la mercadería para lo que se usa. */
export const alcanza = (n: NecesidadProduccion, insumos: readonly Insumo[]): boolean =>
  Object.entries(n.uso).every(([id, q]) => (insumos.find((i) => i.id === id)?.stock ?? 0) - q > -1e-9);

/**
 * Para cuánto alcanza: lo máximo que se puede fabricar de una receta con la mercadería que hay
 * (contando las preparaciones que se pueden hacer en el momento). paso = 1 para productos, 0,1 para kg.
 */
export function maximoPosible(r: Receta, insumos: readonly Insumo[], recetas: readonly Receta[], paso = 1): number {
  const ok = (n: number) => alcanza(necesidades([[r, n * paso]], insumos, recetas), insumos);
  if (!r.ing.length || !ok(1)) return 0;
  let alto = 1;
  while (alto < 1e6 && ok(alto * 2)) alto *= 2;
  let bajo = alto;
  alto = Math.min(alto * 2, 1e6);
  while (alto - bajo > 1) {
    const m = Math.floor((bajo + alto) / 2);
    if (ok(m)) bajo = m;
    else alto = m;
  }
  return Math.round(bajo * paso * 1000) / 1000;
}

/** Cuánto comprar de una mercadería para tener 3 veces el mínimo. */
export function sugerido(i: Insumo): number {
  const falta = Math.max(0, i.min * 3 - i.stock);
  return i.unidad === 'u' ? Math.ceil(falta / 10) * 10 : Math.ceil(falta * 2) / 2;
}
