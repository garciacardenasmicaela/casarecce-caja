/**
 * Cuentas de plata. Todo en pesos enteros y porcentajes enteros, con la MISMA
 * cuenta que hace la base (0106): nunca se multiplica por 1,10 ni 0,90, así no
 * aparecen errores de redondeo de JavaScript (ej. 15 × 1,1 = 16,500000000000004).
 */

/** Redondea a pesos enteros (mitad para arriba, igual que la base con montos positivos). */
export const redondear = (n: number) => Math.round(Number(n) || 0);

/** El porcentaje de un monto, en pesos enteros. Ej: porcentaje(12600, 10) = 1260 */
export const porcentaje = (monto: number, pct: number) => Math.round((redondear(monto) * Math.round(pct)) / 100);

/** Monto con recargo. Ej: conRecargo(12600, 10) = 13860 */
export const conRecargo = (monto: number, pct: number) => Math.round((redondear(monto) * (100 + Math.round(pct))) / 100);

/** Lo que cubre un pago con recargo, sin el recargo. Ej: sinRecargo(13860, 10) = 12600 */
export const sinRecargo = (monto: number, pct: number) => Math.round((redondear(monto) * 100) / (100 + Math.round(pct)));

/** Suma montos enteros. */
export const sumar = (montos: number[]) => montos.reduce((a, m) => a + redondear(m), 0);
