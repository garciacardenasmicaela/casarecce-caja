import { Producto } from './models';

const nfmt = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 3 });

/** "1 plancha", "3 planchas", "12 unidades". */
export function sueltoTxt(q: number, suelto: Producto['suelto']): string {
  const uno = Math.abs(q - 1) < 1e-9;
  return `${nfmt.format(q)} ${suelto === 'plancha' ? (uno ? 'plancha' : 'planchas') : uno ? 'unidad' : 'unidades'}`;
}

/** Cuántas cajas completas se pueden armar con lo que sobró (0 si no se sabe cuánto lleva una caja). */
export function cajasConRemanente(p: Producto): number {
  return p.porCaja ? Math.floor((p.remanente + 1e-9) / p.porCaja) : 0;
}
