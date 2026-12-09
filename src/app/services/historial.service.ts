import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { resumen } from '../core/calculos';
import { Evento, EventoVenta } from '../core/models';
import { DIAS, MESES, conMayuscula, fechaLarga, inicioDia, sumaDias } from '../core/utils/fechas';
import { DatosService, mensajeError } from './datos.service';
import { COLUMNAS_VENTA, Fila, FilaPago, FilaVenta, aCobro, aCompra, aImprevisto, aMerma, aProd, eventosDeVentas, leerTodo } from './filas';
import { SupabaseService } from './supabase.service';

export type { TipoPeriodo } from '../core/comparar';
import { TipoPeriodo, fraseComparacion, periodoAnterior } from '../core/comparar';
export type VistaHistorial = 'resumen' | 'movs' | 'prods';
export type FiltroHistorial = 'todo' | 'venta' | 'prod' | 'compra' | 'imprevisto';

/**
 * Qué período está mirando el historial y los números de ese período.
 * Los movimientos del período se piden al servidor (solo ese período, de a 1000 filas)
 * cada vez que cambia el período o se vuelve a leer la base.
 */
@Injectable({ providedIn: 'root' })
export class HistorialService {
  private readonly datos = inject(DatosService);
  private readonly sb = inject(SupabaseService).client;

  /** Movimientos del período que se está mirando. */
  private readonly _eventos = signal<readonly Evento[]>([]);
  readonly cargando = signal(false);
  readonly error = signal<string | null>(null);
  /** "Vendiste 12 % más que el mes pasado" (null si no hay con qué comparar). */
  readonly comparacion = signal<{ texto: string; sube: boolean } | null>(null);
  /** Para no mostrar una respuesta vieja si se cambió de período mientras se leía. */
  private pedido = 0;

  constructor() {
    effect(() => {
      const [ini, fin] = this.rango();
      this.datos.version(); // se vuelve a pedir si cambió algo en la base
      if (!this.datos.usuario()) return;
      untracked(() => this.leerPeriodo(ini, fin));
    });
  }

  /** Pide al servidor todos los movimientos de [ini, fin). */
  private async leerPeriodo(ini: Date, fin: Date): Promise<void> {
    const n = ++this.pedido;
    this.comparacion.set(null);
    if (ini.getTime() > Date.now()) {
      this._eventos.set([]);
      return;
    }
    this.cargando.set(true);
    this.error.set(null);
    const desde = ini.toISOString();
    const hasta = fin.toISOString();
    const enRango = (col: string) => ({ filtrar: (q: any) => q.gte(col, desde).lt(col, hasta) }); // eslint-disable-line @typescript-eslint/no-explicit-any
    try {
      const [ventas, saldos, prods, compras, imprevistos, bajas] = await Promise.all([
        leerTodo<FilaVenta>(this.sb, 'ventas', COLUMNAS_VENTA, 'creada', enRango('creada')),
        // Saldos de señas cobrados en el período (la seña puede ser de antes)
        leerTodo<FilaPago & { ventas: { id: string; cliente: string | null } }>(this.sb, 'pagos', '*,ventas(id,cliente)', 'creado', {
          filtrar: (q) => q.eq('es_saldo', true).gte('creado', desde).lt('creado', hasta),
        }),
        leerTodo<Fila>(this.sb, 'producciones', '*', 'creada', enRango('creada')),
        leerTodo<Fila>(this.sb, 'compras', '*', 'creada', enRango('creada')),
        leerTodo<Fila>(this.sb, 'imprevistos', '*', 'creada', enRango('creada')),
        leerTodo<Fila>(this.sb, 'bajas', '*', 'creada', enRango('creada')),
      ]);
      if (n !== this.pedido) return;
      const eventos: Evento[] = [
        // Las ventas sin los cobros de saldo (esos vienen aparte, por la fecha del cobro)
        ...eventosDeVentas(ventas.map((v) => ({ ...v, pagos: v.pagos.filter((p) => !p.es_saldo) }))),
        ...saldos.map((p) => aCobro(p, p.ventas)),
        ...prods.map(aProd),
        ...compras.map(aCompra),
        ...imprevistos.map(aImprevisto),
        ...bajas.map(aMerma),
      ].sort((a, b) => a.t - b.t);
      this._eventos.set(eventos);
      await this.comparar(n, ini, fin);
    } catch (e) {
      if (n === this.pedido) this.error.set(mensajeError(e));
    } finally {
      if (n === this.pedido) this.cargando.set(false);
    }
  }

  /** Compara lo vendido con el período anterior (solo pide los totales de las ventas). */
  private async comparar(n: number, ini: Date, fin: Date): Promise<void> {
    const ahora = new Date();
    const [a, z, enCurso] = periodoAnterior(this.tipo(), ini, fin, ahora);
    const antes = await leerTodo<{ total: number }>(this.sb, 'ventas', 'total', 'creada', {
      filtrar: (q) => q.gte('creada', a.toISOString()).lt('creada', z.toISOString()).is('anulada', null),
    });
    if (n !== this.pedido) return;
    const anterior = antes.reduce((s, v) => s + Number(v.total), 0);
    const actual = this.eventos()
      .filter((e) => e.tipo === 'venta' && !e.anulada && e.t <= ahora.getTime())
      .reduce((s, e) => s + (e.tipo === 'venta' ? e.total : 0), 0);
    const texto = fraseComparacion(this.tipo(), actual, anterior, enCurso, ini);
    this.comparacion.set(texto ? { texto, sube: actual >= anterior } : null);
  }

  /** Una venta del período por su id (para el ticket o anular desde el historial). */
  venta(id?: string): EventoVenta | undefined {
    const e = this._eventos().find((x) => 'id' in x && x.id === id);
    return e?.tipo === 'venta' ? e : undefined;
  }

  readonly tipo = signal<TipoPeriodo>('dia');
  readonly ref = signal<Date>(inicioDia(new Date()));
  readonly vista = signal<VistaHistorial>('resumen');
  readonly filtro = signal<FiltroHistorial>('todo');
  /** Cuántos movimientos se muestran (de a 10). */
  readonly mas = signal(10);

  /** Desde, hasta y el título del período ("Semana del 23 de noviembre al 29 de noviembre"). */
  readonly rango = computed<[Date, Date, string]>(() => {
    const r = this.ref();
    const t = this.tipo();
    if (t === 'dia') return [inicioDia(r), sumaDias(inicioDia(r), 1), fechaLarga(r)];
    if (t === 'semana') {
      const lun = sumaDias(inicioDia(r), -((r.getDay() + 6) % 7));
      const dom = sumaDias(lun, 6);
      return [
        lun,
        sumaDias(lun, 7),
        `Semana del ${lun.getDate()} de ${MESES[lun.getMonth()]} al ${dom.getDate()} de ${MESES[dom.getMonth()]}`,
      ];
    }
    if (t === 'mes')
      return [
        new Date(r.getFullYear(), r.getMonth(), 1),
        new Date(r.getFullYear(), r.getMonth() + 1, 1),
        `${conMayuscula(MESES[r.getMonth()])} de ${r.getFullYear()}`,
      ];
    return [new Date(r.getFullYear(), 0, 1), new Date(r.getFullYear() + 1, 0, 1), `Año ${r.getFullYear()}`];
  });

  /** Movimientos del período. */
  readonly eventos = this._eventos.asReadonly();
  readonly resumen = computed(() => resumen(this.eventos()));
  readonly futuro = computed(() => this.rango()[0].getTime() > Date.now());

  /** Para el gráfico: un tramo por hora (día), por día (semana/mes) o por mes (año). */
  readonly tramos = computed(() => {
    const [ini, fin] = this.rango();
    const t = this.tipo();
    let b: [Date, Date, string][];
    if (t === 'dia')
      b = Array.from({ length: 14 }, (_, k) => [
        new Date(ini.getTime() + (k + 8) * 3600e3),
        new Date(ini.getTime() + (k + 9) * 3600e3),
        `${k + 8}h`,
      ]);
    else if (t === 'año')
      b = Array.from({ length: 12 }, (_, k) => [
        new Date(ini.getFullYear(), k, 1),
        new Date(ini.getFullYear(), k + 1, 1),
        MESES[k].slice(0, 3),
      ]);
    else {
      const n = Math.round((fin.getTime() - ini.getTime()) / 86400e3);
      b = Array.from({ length: n }, (_, k) => {
        const d = sumaDias(ini, k);
        return [d, sumaDias(d, 1), t === 'semana' ? DIAS[d.getDay()].slice(0, 3) : String(d.getDate())];
      });
    }
    // Una sola pasada: cada movimiento va a su tramo (antes se filtraba la lista entera por tramo)
    const grupos: Evento[][] = b.map(() => []);
    let k = 0;
    for (const e of this.eventos()) {
      while (k < b.length && e.t >= b[k][1].getTime()) k++;
      if (k >= b.length) break;
      if (e.t >= b[k][0].getTime()) grupos[k].push(e);
    }
    return b.map(([, , l], i) => {
      const r = resumen(grupos[i]);
      return { l, v: r.ventas, g: r.compras + r.produccion };
    });
  });

  coincide(e: Evento, f: FiltroHistorial): boolean {
    return f === 'todo' || e.tipo === f || (f === 'imprevisto' && e.tipo === 'merma') || (f === 'venta' && e.tipo === 'cobro');
  }

  /** Pasar al período anterior (-1) o siguiente (+1). */
  mover(dir: number): void {
    const r = new Date(this.ref());
    const t = this.tipo();
    if (t === 'dia') r.setDate(r.getDate() + dir);
    else if (t === 'semana') r.setDate(r.getDate() + 7 * dir);
    else if (t === 'mes') r.setMonth(r.getMonth() + dir, 1);
    else r.setFullYear(r.getFullYear() + dir, 0, 1);
    this.ref.set(r);
    this.mas.set(10);
  }

  /** Ir a un día o año en particular (desde Inicio o desde un cierre). */
  ir(tipo: TipoPeriodo, ref: Date, vista: VistaHistorial = 'resumen'): void {
    this.tipo.set(tipo);
    this.ref.set(ref);
    this.vista.set(vista);
    this.filtro.set('todo');
    this.mas.set(10);
  }
}
