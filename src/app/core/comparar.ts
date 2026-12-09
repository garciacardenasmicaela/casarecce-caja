/**
 * Comparaciones en una frase: "Vendiste 12 % más que el mes pasado".
 * Si el período todavía no terminó, se compara con el anterior hasta el mismo momento
 * ("a esta altura del mes pasado"), así no se compara medio mes con un mes entero.
 */
import { DIAS } from './utils/fechas';

export type TipoPeriodo = 'dia' | 'semana' | 'mes' | 'año';

/** El período anterior equivalente: [desde, hasta). Para un día, el mismo día de la semana pasada. */
export function periodoAnterior(tipo: TipoPeriodo, ini: Date, fin: Date, ahora: Date): [Date, Date, boolean] {
  const enCurso = ini.getTime() <= ahora.getTime() && ahora.getTime() < fin.getTime();
  const a = new Date(ini);
  const z = new Date(fin);
  if (tipo === 'dia' || tipo === 'semana') {
    a.setDate(a.getDate() - 7);
    z.setDate(z.getDate() - 7);
  } else if (tipo === 'mes') {
    a.setMonth(a.getMonth() - 1, 1);
    z.setMonth(z.getMonth() - 1, 1);
  } else {
    a.setFullYear(a.getFullYear() - 1, 0, 1);
    z.setFullYear(z.getFullYear() - 1, 0, 1);
  }
  if (enCurso) {
    // Hasta el mismo momento del período anterior (sin pasarse del final)
    const corte = new Date(a.getTime() + (ahora.getTime() - ini.getTime()));
    if (corte < z) return [a, corte, true];
  }
  return [a, z, enCurso];
}

/** La frase, o null si no hay con qué comparar. */
export function fraseComparacion(tipo: TipoPeriodo, actual: number, anterior: number, enCurso: boolean, ini: Date): string | null {
  if (anterior <= 0) return null;
  const pct = Math.round(((actual - anterior) / anterior) * 100);
  const contra = {
    dia: enCurso ? `que el ${DIAS[ini.getDay()]} pasado a esta hora` : `que el ${DIAS[ini.getDay()]} anterior`,
    semana: enCurso ? 'que a esta altura de la semana pasada' : 'que la semana anterior',
    mes: enCurso ? 'que a esta altura del mes pasado' : 'que el mes anterior',
    año: enCurso ? 'que a esta altura del año pasado' : 'que el año anterior',
  }[tipo];
  const verbo = enCurso ? 'Vas vendiendo' : 'Vendiste';
  if (pct === 0) return `${verbo} lo mismo ${contra}.`;
  return `${verbo} ${Math.abs(pct)} % ${pct > 0 ? 'más' : 'menos'} ${contra}.`;
}
