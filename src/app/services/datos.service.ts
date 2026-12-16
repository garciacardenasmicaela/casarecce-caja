import { Injectable, computed, inject, signal } from '@angular/core';
import { SupabaseClient } from '@supabase/supabase-js';
import * as calc from '../core/calculos';
import {
  Accion,
  CategoriaLog,
  CierreAnio,
  CierreDia,
  Configuracion,
  Evento,
  EventoVenta,
  Insumo,
  Jornada,
  PedidoWeb,
  PorVencer,
  Producto,
  Receta,
  Retiro,
  Rol,
} from '../core/models';
import { inicioDia, isoDia, sumaDias } from '../core/utils/fechas';
import { COLUMNAS_VENTA, Fila, FilaVenta, aCompra, aImprevisto, aMerma, aProd, eventosDeVentas, leerTodo, ms, num } from './filas';
import { SupabaseService } from './supabase.service';

/** Error con un mensaje para mostrarle a la persona. */
export class ErrorCaja extends Error {}
/** No se pudo hablar con la base (no hay internet). */
export class ErrorRed extends ErrorCaja {}

/** true si el error es por falta de conexión (y no porque la base dijo que no). */
export function esErrorDeRed(e: unknown): boolean {
  if (e instanceof ErrorRed) return true;
  if (e instanceof ErrorCaja) return false;
  const m = (e as { message?: string })?.message ?? String(e ?? '');
  return (
    /Failed to fetch|NetworkError|network|Load failed|fetch failed|ERR_INTERNET|timed? ?out|abort/i.test(m) ||
    (typeof navigator !== 'undefined' && !navigator.onLine)
  );
}

/** Una venta hecha sin internet que todavía no llegó a la base (la maneja ColaService). */
export interface VentaLocal {
  evento: EventoVenta;
  items: { pid: string; cant: number }[];
}

export const MENSAJES: Record<string, string> = {
  sin_stock: 'No hay stock suficiente',
  descuento_sin_autorizacion: 'La clave del dueño no es correcta',
  necesita_dueno: 'La clave del dueño no es correcta',
  dia_cerrado: 'Ese día ya está cerrado: no se puede modificar',
  ya_saldada: 'Esta venta ya se terminó de cobrar: no se puede anular',
  no_hay_saldo: 'Esta venta no tiene saldo para cobrar',
  sena_incompleta: 'Completá el nombre del cliente y cuánto deja',
  faltan_dos_medios: 'Escribí cuánto paga con el primer medio',
  no_alcanza: 'No alcanza la mercadería',
  sin_jornada: 'Primero tocá “Iniciar producción de hoy”',
  clave_incorrecta: 'Clave incorrecta, probá de nuevo',
  demasiados_intentos: 'Demasiados intentos. Esperá 5 minutos y probá de nuevo',
  cuenta_no_habilitada: 'Esta cuenta no está habilitada para usar la caja',
  datos_invalidos: 'Revisá los datos: hay algo que no está bien',
  producto_inexistente: 'Uno de los productos ya no existe',
  no_existe: 'No se encontró',
  sin_precio: 'Ese producto todavía no tiene precio: ponéselo en Stock',
  falta_configurar: 'Primero guardá el número y la clave de CallMeBot',
  numero_invalido: 'Revisá el número de WhatsApp',
  ya_no_se_puede_deshacer: 'Pasó más de un minuto: anulala desde "Ventas de hoy"',
};

/** Convierte cualquier error de Supabase en un mensaje simple. */
export function mensajeError(e: unknown): string {
  if (e instanceof ErrorCaja) return e.message;
  const m = (e as { message?: string })?.message ?? '';
  if (esErrorDeRed(e)) return 'No hay conexión con la base de datos. Revisá internet.';
  if (/Solo el dueño|Sin permiso|permission denied|row-level security/i.test(m)) return 'No tenés permiso para hacer esto';
  if (/foreign key|violates/i.test(m)) return 'No se puede: está en uso en otro lado';
  return m && m.length < 140 ? m : 'Algo salió mal. Probá de nuevo.';
}

/** El último cierre que ya se le mostró a esta computadora (para no repetir el aviso). */
interface CierreVisto {
  dia: string | null;
  anio: number | null;
}
const CLAVE_VISTO = 'casarecce-cierre-visto';
let vistoEnMemoria: CierreVisto = { dia: null, anio: null };
function leerVisto(): CierreVisto {
  try {
    return { ...vistoEnMemoria, ...JSON.parse(globalThis.localStorage?.getItem(CLAVE_VISTO) ?? '{}') };
  } catch {
    return vistoEnMemoria;
  }
}
function guardarVisto(v: CierreVisto): void {
  vistoEnMemoria = v;
  try {
    globalThis.localStorage?.setItem(CLAVE_VISTO, JSON.stringify(v));
  } catch {
    /* sin almacenamiento: queda en memoria */
  }
}

/** Días hacia atrás que se tienen siempre en memoria (lo anterior lo pide el Historial). */
export const DIAS_EN_MEMORIA = 7;

interface Cierres {
  dias: Readonly<Record<string, CierreDia>>;
  anios: Readonly<Record<string, CierreAnio>>;
}
const CONFIG_VACIA: Configuracion = { fondos: {}, arqueos: {}, margen: 40, cargaLista: true };

/** Los montos del registro vienen de distintos lugares ("$ 5,000", "$ 20900.00"): todos como "$ 20.900". */
export const plataPareja = (t: string): string =>
  t.replace(/\$ ?(-?[\d.,]+)/g, (todo, n: string) => {
    // "5,000" (coma de miles) o "20900.00" (punto decimal) → número
    const limpio = /^-?\d{1,3}(,\d{3})+$/.test(n) ? n.replace(/,/g, '') : /^-?\d{1,3}(\.\d{3})+$/.test(n) ? n.replace(/\./g, '') : n;
    const v = Number(limpio);
    return Number.isFinite(v) ? '$ ' + new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 }).format(Math.round(v)) : todo;
  });

/**
 * Los datos de la caja, como un "store" de signals: cada tema (productos, mercadería, recetas,
 * movimientos, cierres, configuración, registro) es un signal de solo lectura y nunca se modifica
 * en el lugar: cuando algo cambia se reemplaza la lista entera. Así cada pantalla se recalcula
 * solo cuando cambia lo que usa.
 *
 * Lo que cambia algo (ventas, compras, producción…) se hace con funciones de la base (`ejecutar`)
 * y después se vuelve a leer (`cargar`). En memoria se tienen solo los últimos días más las señas
 * sin cobrar; el Historial pide al servidor el período que se está mirando.
 */

@Injectable({ providedIn: 'root' })
export class DatosService {
  private readonly sb = inject(SupabaseService).client;

  // ---- Lo que vino de la base (se reemplaza entero en cada lectura) ----
  private readonly _productos = signal<readonly Producto[]>([]);
  private readonly _eventos = signal<readonly Evento[]>([]);
  private readonly _insumos = signal<readonly Insumo[]>([]);
  private readonly _recetas = signal<readonly Receta[]>([]);
  private readonly _cierres = signal<Cierres>({ dias: {}, anios: {} });
  private readonly _log = signal<readonly Accion[]>([]);
  private readonly _retiros = signal<readonly Retiro[]>([]);
  private readonly _jornadas = signal<readonly Jornada[]>([]);
  private readonly _pedidosWeb = signal<readonly PedidoWeb[]>([]);
  private readonly _config = signal<Configuracion>(CONFIG_VACIA);
  private readonly _primerAnio = signal(new Date().getFullYear());
  /** Ventas hechas sin internet que todavía no llegaron (las maneja ColaService). */
  private readonly _locales = signal<readonly VentaLocal[]>([]);

  // ---- Lo que leen las pantallas ----
  readonly insumos = this._insumos.asReadonly();
  readonly recetas = this._recetas.asReadonly();
  readonly cierres = this._cierres.asReadonly();
  readonly log = this._log.asReadonly();
  /** Retiros de efectivo de estos días (sin los anulados). */
  readonly retiros = this._retiros.asReadonly();
  /** Pedidos de la web sin retirar, el más nuevo primero. */
  readonly pedidosWeb = this._pedidosWeb.asReadonly();
  /** Días de producción, el más nuevo primero. */
  readonly jornadas = this._jornadas.asReadonly();
  /** La producción de hoy (abierta o terminada), si se inició. */
  readonly jornadaHoy = computed(() => this._jornadas().find((j) => j.dia === this.hoy()));
  readonly config = this._config.asReadonly();
  /** Vencidos o que vencen en los próximos 2 días. */
  private readonly _porVencer = signal<readonly PorVencer[]>([]);
  readonly porVencer = this._porVencer.asReadonly();

  /** Ventas sin enviar que todavía no aparecen en la base. */
  private readonly localesPendientes = computed(() => {
    const ids = new Set(this._eventos().map((e) => ('id' in e ? e.id : '')));
    return this._locales().filter((l) => !ids.has(l.evento.id));
  });

  /** Productos con el stock ya descontado de las ventas sin enviar. */
  readonly productos = computed<readonly Producto[]>(() => {
    const pend = this.localesPendientes();
    if (!pend.length) return this._productos();
    const menos = new Map<string, number>();
    for (const l of pend) for (const it of l.items) menos.set(it.pid, (menos.get(it.pid) ?? 0) + it.cant);
    return this._productos().map((p) => (menos.has(p.id) ? { ...p, stock: Math.max(0, p.stock - menos.get(p.id)!) } : p));
  });

  /** Movimientos de estos días (más las señas sin cobrar), del más viejo al más nuevo. */
  readonly eventos = computed<readonly Evento[]>(() => {
    const pend = this.localesPendientes();
    const base = this._eventos();
    return pend.length ? [...base, ...pend.map((l) => l.evento)].sort((a, b) => a.t - b.t) : base;
  });

  /** Quién está usando el sistema ahora. */
  readonly usuario = signal<Rol | null>(null);
  /** true mientras se leen los datos. */
  readonly cargando = signal(false);
  /** true cuando ya se leyó todo al menos una vez. */
  readonly listo = signal(false);
  readonly error = signal<string | null>(null);
  /** Número de la última lectura pedida (ver cargar). */
  private lectura = 0;
  /** Cambia cada vez que se vuelve a leer la base (el Historial lo usa para refrescar su período). */
  readonly version = signal(0);

  /** Cierres que se hicieron solos y todavía no se mostraron. */
  readonly cierresNuevos = signal<{ dias: string[]; anios: number[] } | null>(null);
  /** El día de hoy ('aaaa-mm-dd'). Cambia a la medianoche (ver revisarMedianoche). */
  readonly hoy = signal(isoDia(new Date()));

  // ---- Búsquedas rápidas ----
  private readonly porIdProd = computed(() => new Map(this.productos().map((p) => [p.id, p])));
  private readonly porIdIns = computed(() => new Map(this._insumos().map((i) => [i.id, i])));
  private readonly porIdEvento = computed(() => new Map(this.eventos().flatMap((e) => ('id' in e ? [[e.id, e] as const] : []))));

  prod = (id?: string) => (id ? this.porIdProd().get(id) : undefined);
  ins = (id?: string) => (id ? this.porIdIns().get(id) : undefined);
  receta = (id?: string) => this._recetas().find((r) => r.id === id);
  recetaDe = (pid?: string) => (pid ? this._recetas().find((r) => r.prod === pid) : undefined);
  /** Una venta o cobro de estos días por su id. */
  evento = (id?: string) => (id ? this.porIdEvento().get(id) : undefined);
  venta = (id?: string): EventoVenta | undefined => {
    const e = this.evento(id);
    return e?.tipo === 'venta' ? e : undefined;
  };

  // ---- Lo de hoy ----
  readonly eventosHoy = computed(() => {
    const ini = inicioDia(new Date(this.hoy() + 'T00:00')).getTime();
    const fin = sumaDias(new Date(ini), 1).getTime();
    return this.eventos().filter((e) => e.t >= ini && e.t < fin);
  });
  readonly ventasDeHoy = computed(() => this.eventosHoy().filter((e): e is EventoVenta => e.tipo === 'venta' && !e.anulada));
  readonly ventasPendientes = computed(() =>
    this.eventos().filter((e): e is EventoVenta => e.tipo === 'venta' && (e.saldo ?? 0) > 0 && !e.saldada && !e.anulada),
  );
  /** Efectivo que entró hoy (sin el fondo inicial). */
  readonly efectivoHoy = computed(() => calc.porMedioDe(this.eventosHoy()).efectivo.m);
  readonly retirosHoy = computed(() => this._retiros().filter((r) => isoDia(new Date(r.t)) === this.hoy()));
  /** Efectivo que se sacó del cajón hoy. */
  readonly retiradoHoy = computed(() => this.retirosHoy().reduce((s, r) => s + r.monto, 0));
  /** Lo que debería haber en el cajón: fondo inicial + efectivo cobrado − retiros. */
  readonly efectivoEnCajon = computed(() => (this._config().fondos[this.hoy()] ?? 0) + this.efectivoHoy() - this.retiradoHoy());

  // =====================================================================
  // Leer de Supabase
  // =====================================================================

  /** Lee lo que el rol actual puede ver. */
  async cargar(): Promise<void> {
    const rol = this.usuario();
    if (!rol) return;
    const dueno = rol === 'dueno';
    // Si se piden dos lecturas casi juntas, solo vale la última (una respuesta vieja no pisa una nueva)
    const n = ++this.lectura;
    this.cargando.set(true);
    this.error.set(null);
    try {
      const desde = sumaDias(inicioDia(new Date()), -DIAS_EN_MEMORIA).toISOString();
      const recientes = { filtrar: (q: any) => q.gte('creada', desde) }; // eslint-disable-line @typescript-eslint/no-explicit-any
      const vacio = Promise.resolve([] as never[]);
      const sb = this.sb;
      const [
        productos,
        ventas,
        fondos,
        config,
        cierresDia,
        primera,
        insumos,
        recetas,
        prods,
        compras,
        imprevistos,
        bajas,
        arqueos,
        cierresAnio,
        log,
        retiros,
        jornadas,
        pedidos,
      ] = await Promise.all([
        leerTodo<Fila>(
          sb,
          'productos',
          'id,nombre,categoria,precio,stock,unidad,imagen_url,dias_vencimiento,en_web,por_caja,suelto,remanente',
          'nombre',
        ),
        // Ventas de estos días + señas sin cobrar de cualquier fecha
        leerTodo<FilaVenta>(sb, 'ventas', COLUMNAS_VENTA, 'creada', {
          filtrar: (q) => q.or(`creada.gte.${desde},and(saldo.gt.0,saldada.is.null,anulada.is.null)`),
        }),
        leerTodo<{ dia: string; monto: number }>(sb, 'fondos', 'dia,monto', 'dia'),
        sb.from('caja_config').select('margen,carga_inicial_lista').maybeSingle(),
        leerTodo<{ dia: string; cerrado: string; datos: Omit<CierreDia, 'fecha'> }>(sb, 'cierres_dia', 'dia,cerrado,datos', 'dia'),
        sb.from('ventas').select('creada').order('creada').limit(1).maybeSingle(),
        dueno ? leerTodo<Fila>(sb, 'insumos', '*', 'nombre') : vacio,
        dueno
          ? leerTodo<{
              id: string;
              producto_id: string | null;
              insumo_id: string | null;
              rinde: number;
              receta_ingredientes: { insumo_id: string; cantidad: number }[];
            }>(sb, 'recetas', 'id,producto_id,insumo_id,rinde,receta_ingredientes(insumo_id,cantidad)', 'created_at')
          : vacio,
        dueno ? leerTodo<Fila>(sb, 'producciones', '*', 'creada', recientes) : vacio,
        dueno ? leerTodo<Fila>(sb, 'compras', '*', 'creada', recientes) : vacio,
        dueno ? leerTodo<Fila>(sb, 'imprevistos', '*', 'creada', recientes) : vacio,
        dueno ? leerTodo<Fila>(sb, 'bajas', '*', 'creada', recientes) : vacio,
        dueno ? leerTodo<Fila>(sb, 'arqueos', '*', 'dia') : vacio,
        dueno
          ? leerTodo<{ anio: number; cerrado: string; datos: Record<string, unknown>; stock: CierreAnio['stock'] }>(
              sb,
              'cierres_anio',
              '*',
              'anio',
            )
          : vacio,
        dueno ? leerTodo<Fila>(sb, 'auditoria', '*', 'creada', { asc: false, limite: 3000 }) : vacio,
        leerTodo<Fila>(sb, 'retiros', 'id,creada,monto,motivo,rol', 'creada', {
          filtrar: (q) => q.gte('creada', desde).is('anulado', null),
        }),
        dueno ? leerTodo<Fila>(sb, 'jornadas', 'id,dia,inicio,fin,notas', 'dia', { asc: false, limite: 400 }) : vacio,
        // Pedidos de la web sin retirar (de las últimas 2 semanas)
        leerTodo<Fila>(sb, 'pedidos', 'id,numero,nombre,total,items,reserva,reservado,created_at', 'created_at', {
          asc: false,
          limite: 200,
          filtrar: (q) => q.in('estado', ['nuevo', 'confirmado']).gte('created_at', sumaDias(new Date(), -14).toISOString()),
        }).catch(() => [] as Fila[]),
      ]);
      if (n !== this.lectura || this.usuario() !== rol) return;

      const productosNuevos: Producto[] = productos.map((p) => ({
        id: String(p['id']),
        nombre: String(p['nombre']),
        categoria: p['categoria'] as Producto['categoria'],
        precio: num(p['precio']),
        stock: num(p['stock']),
        unidad: String(p['unidad'] ?? 'unidad'),
        foto: (p['imagen_url'] as string) || undefined,
        diasVence: p['dias_vencimiento'] == null ? undefined : num(p['dias_vencimiento']),
        enWeb: p['en_web'] !== false,
        porCaja: p['por_caja'] == null ? undefined : num(p['por_caja']),
        suelto: p['suelto'] === 'plancha' ? 'plancha' : 'unidad',
        remanente: num(p['remanente']),
      }));
      const insumosNuevos: Insumo[] = insumos.map((i) => ({
        id: String(i['id']),
        nombre: String(i['nombre']),
        unidad: i['unidad'] as Insumo['unidad'],
        stock: num(i['stock']),
        costo: num(i['costo']),
        min: num(i['minimo']),
      }));
      const recetasNuevas: Receta[] = recetas.map((r) => ({
        id: r.id,
        prod: r.producto_id ?? undefined,
        ins: r.insumo_id ?? undefined,
        rinde: num(r.rinde),
        ing: r.receta_ingredientes.map((x) => [x.insumo_id, num(x.cantidad)] as [string, number]),
      }));
      const configNueva: Configuracion = {
        margen: num(config.data?.margen ?? 40),
        cargaLista: !!config.data?.carga_inicial_lista,
        fondos: Object.fromEntries(fondos.map((f) => [f.dia, num(f.monto)])),
        arqueos: Object.fromEntries(
          arqueos.map((a) => [
            String(a['dia']),
            { contado: num(a['contado']), esperado: num(a['esperado']), fondo: num(a['fondo']), t: ms(a['creado']), user: a['rol'] as Rol },
          ]),
        ),
      };
      const cierresNuevos: Cierres = {
        dias: Object.fromEntries(
          cierresDia.map((c) => [
            c.dia,
            { ...c.datos, fecha: c.dia, cerradoEn: ms(c.cerrado), ejecutadoEn: ms(c.cerrado), auto: true } as CierreDia,
          ]),
        ),
        anios: Object.fromEntries(
          cierresAnio.map((c) => [
            String(c.anio),
            {
              ...(c.datos as object),
              anio: c.anio,
              cerradoEn: ms(c.cerrado),
              ejecutadoEn: ms(c.cerrado),
              auto: true,
              stock: c.stock,
            } as CierreAnio,
          ]),
        ),
      };
      const logNuevo: Accion[] = log.reverse().map((l) => ({
        t: ms(l['creada']),
        user: (l['rol'] ?? 'sistema') as Accion['user'],
        accion: String(l['accion']),
        detalle: plataPareja(String(l['detalle'] ?? '')),
        cat: l['cat'] as CategoriaLog,
      }));
      const eventos: Evento[] = [
        ...eventosDeVentas(ventas),
        ...prods.map(aProd),
        ...compras.map(aCompra),
        ...imprevistos.map(aImprevisto),
        ...bajas.map(aMerma),
      ].sort((a, b) => a.t - b.t);

      this._productos.set(productosNuevos);
      this._insumos.set(insumosNuevos);
      this._recetas.set(recetasNuevas);
      this._config.set(configNueva);
      this._cierres.set(cierresNuevos);
      this._log.set(logNuevo);
      this._retiros.set(
        retiros.map((r) => ({
          id: String(r['id']),
          t: ms(r['creada']),
          monto: num(r['monto']),
          motivo: String(r['motivo'] ?? ''),
          user: r['rol'] as Rol,
        })),
      );
      this._jornadas.set(
        jornadas.map((j) => ({
          id: String(j['id']),
          dia: String(j['dia']),
          inicio: ms(j['inicio']),
          fin: j['fin'] ? ms(j['fin']) : undefined,
          notas: String(j['notas'] ?? ''),
        })),
      );
      this._pedidosWeb.set(
        pedidos.map((x) => ({
          id: String(x['id']),
          numero: String(x['numero'] ?? ''),
          nombre: String(x['nombre'] ?? ''),
          total: num(x['total']),
          t: ms(x['created_at']),
          reservado: !!x['reservado'],
          items: ((x['items'] as { nombre?: string; cantidad?: number }[]) ?? []).map((i) => ({
            nombre: String(i.nombre ?? ''),
            cantidad: num(i.cantidad),
          })),
          reserva: ((x['reserva'] as { producto_id: string; cantidad: number }[]) ?? []).map((r) => ({
            producto_id: String(r.producto_id),
            cantidad: num(r.cantidad),
          })),
        })),
      );
      this._eventos.set(eventos);
      this._primerAnio.set(primera.data ? new Date(primera.data.creada).getFullYear() : new Date().getFullYear());
      await this.leerPorVencer();
      if (n !== this.lectura) return;
      this.listo.set(true);
      this.version.update((v) => v + 1);
    } catch (e) {
      if (n !== this.lectura) return;
      this.error.set(mensajeError(e));
      throw e;
    } finally {
      if (n === this.lectura) this.cargando.set(false);
    }
  }

  /** Lo que está vencido o vence pronto (si falla, no frena el resto). */
  private async leerPorVencer(): Promise<void> {
    const { data, error } = await this.sb.rpc('por_vencer', { p_dias: 2 });
    if (error || !Array.isArray(data)) return;
    this._porVencer.set(
      (data as Record<string, unknown>[]).map((x) => ({
        pid: String(x['producto_id']),
        nombre: String(x['nombre']),
        unidades: num(x['unidades']),
        fabricado: String(x['fabricado']),
        vence: String(x['vence']),
        dias: num(x['dias']),
      })),
    );
  }

  /** ColaService avisa qué ventas siguen sin enviar. */
  setLocales(lista: readonly VentaLocal[]): void {
    this._locales.set(lista);
  }

  /** Borra lo que hay en memoria (al salir). */
  vaciar(): void {
    this._productos.set([]);
    this._eventos.set([]);
    this._insumos.set([]);
    this._recetas.set([]);
    this._log.set([]);
    this._retiros.set([]);
    this._jornadas.set([]);
    this._pedidosWeb.set([]);
    this._cierres.set({ dias: {}, anios: {} });
    this._config.set(CONFIG_VACIA);
    this._porVencer.set([]);
    this.cierresNuevos.set(null);
    this.error.set(null);
    this.lectura++; // si había una lectura en camino, no se usa
    this.cargando.set(false);
    this.listo.set(false);
  }

  // =====================================================================
  // Escribir en Supabase
  // =====================================================================

  /**
   * Llama a una función de la base. Si responde {ok:false, motivo}, lanza un ErrorCaja
   * con el mensaje para la persona. Si `recargar` es true, vuelve a leer todo después.
   */
  async ejecutar<T = Record<string, unknown>>(funcion: string, parametros: Record<string, unknown> = {}, recargar = true): Promise<T> {
    // Si la conexión está colgada, a los 15 segundos se da por perdida (y la venta queda guardada en la compu)
    const { data, error } = await this.sb.rpc(funcion, parametros).abortSignal(AbortSignal.timeout(15_000));
    if (error) throw esErrorDeRed(error) ? new ErrorRed(mensajeError(error)) : new ErrorCaja(mensajeError(error));
    const r = data as { ok?: boolean; motivo?: string; producto?: string; quedan?: number } | null;
    if (r && typeof r === 'object' && r.ok === false) {
      if (r.motivo === 'sin_stock' && r.producto) throw new ErrorCaja(`Solo quedan ${r.quedan} de ${r.producto}`);
      throw new ErrorCaja(MENSAJES[r.motivo ?? ''] ?? 'No se pudo hacer');
    }
    if (recargar) await this.cargar();
    return data as T;
  }

  /**
   * Cambia filas de una tabla directamente (lo que no necesita una función especial: precios,
   * datos de la mercadería, fondo inicial…). Las reglas de la base deciden si se puede.
   * Ej: datos.escribir((sb) => sb.from('insumos').update({ nombre }).eq('id', id))
   */
  async escribir(accion: (sb: SupabaseClient) => PromiseLike<{ error: unknown }>, recargar = true): Promise<void> {
    const { error } = await accion(this.sb);
    if (error) throw new ErrorCaja(mensajeError(error));
    if (recargar) await this.cargar();
  }

  /** Anota en el registro quién hizo qué (no frena si falla). */
  reg(accion: string, detalle = '', cat: CategoriaLog = 'otro'): void {
    this._log.update((l) => [...l, { t: Date.now(), user: this.usuario() ?? 'sistema', accion, detalle, cat }]);
    this.sb.rpc('registrar_accion', { p_accion: accion, p_detalle: detalle, p_cat: cat }).then(() => undefined);
  }

  /** La última copia de seguridad completa que hizo la base (solo el dueño). */
  async ultimaCopia(): Promise<{ dia: string; datos: unknown }> {
    const { data, error } = await this.sb.from('respaldos').select('dia,datos').order('dia', { ascending: false }).limit(1).maybeSingle();
    if (error) throw new ErrorCaja(mensajeError(error));
    if (!data) throw new ErrorCaja('Todavía no hay copias: la primera se hace esta noche');
    return data as { dia: string; datos: unknown };
  }

  // =====================================================================
  // Costos y márgenes (con los datos actuales)
  // =====================================================================
  costoTanda = (r: Receta) => calc.costoTanda(r, this._insumos(), this._recetas());
  costoUnidad = (r?: Receta) => calc.costoUnidad(r, this._insumos(), this._recetas());
  /** Lo que cuesta 1 kg / l / u de una mercadería (las preparaciones propias, según su receta). */
  costoInsumo = (id: string) => calc.costoInsumo(id, this._insumos(), this._recetas());
  margen = (r: Receta) => calc.margen(r, this.productos(), this._insumos(), this._recetas());
  precioSugerido = (r: Receta) => calc.precioSugerido(r, this._insumos(), this._config().margen, this._recetas());
  /** La receta de una preparación propia (si la mercadería se fabrica acá). */
  recetaDeInsumo = (iid?: string) => (iid ? this._recetas().find((r) => r.ins === iid) : undefined);
  /** Recetas de productos con precio que ganan menos que el mínimo. */
  readonly recetasMargenBajo = computed(() =>
    this._recetas().filter((r) => (this.prod(r.prod)?.precio ?? 0) > 0 && this.margen(r) < this._config().margen / 100),
  );

  /** Mercadería por debajo del mínimo, con cuánto comprar. */
  readonly listaCompras = computed(() =>
    this._insumos()
      .filter((i) => i.stock <= i.min)
      .map((i) => ({ i, cant: calc.sugerido(i), costo: Math.round(calc.sugerido(i) * i.costo) })),
  );

  // =====================================================================
  // Cierres automáticos: los hace la base todos los días a las 00:01.
  // Al abrir y al pasar la medianoche se le pide que revise, por si el reloj de la base no corrió.
  // =====================================================================
  async cerrarPendientes(avisar: boolean): Promise<void> {
    const { error } = await this.sb.rpc('cerrar_pendientes');
    if (error) return;
    await this.cargar();
    if (!avisar) return;
    // Se avisa de los cierres que esta computadora todavía no mostró (no de todos los viejos)
    const dias = Object.keys(this._cierres().dias).sort();
    const ultimo = dias.at(-1);
    if (!ultimo) return;
    const visto = leerVisto();
    const ayer = isoDia(sumaDias(new Date(this.hoy() + 'T00:00'), -1));
    const nuevos = visto.dia ? dias.filter((k) => k > visto.dia!) : ultimo >= ayer ? [ultimo] : [];
    const anios = Object.keys(this._cierres().anios)
      .map(Number)
      .filter((a) => visto.anio != null && a > visto.anio);
    const ultimoAnio = Math.max(visto.anio ?? 0, ...Object.keys(this._cierres().anios).map(Number));
    guardarVisto({ dia: ultimo, anio: ultimoAnio || null });
    if (nuevos.length || anios.length) this.cierresNuevos.set({ dias: nuevos, anios });
  }

  /** Se llama cada tanto: si pasó la medianoche, cambia el día y revisa los cierres. */
  revisarMedianoche(ahora = new Date()): void {
    const hoy = isoDia(ahora);
    if (hoy === this.hoy()) return;
    this.hoy.set(hoy);
    if (this.usuario()) this.cerrarPendientes(true).catch(() => undefined); // el error queda en error()
  }

  diaCerrado(t: number | Date): boolean {
    return !!this._cierres().dias[isoDia(new Date(t))];
  }

  /** Años que tienen movimientos, del más nuevo al más viejo. */
  readonly aniosDisponibles = computed(() => {
    const ya = Number(this.hoy().slice(0, 4));
    const desde = Math.min(this._primerAnio(), ya);
    return Array.from({ length: ya - desde + 1 }, (_, k) => ya - k);
  });
}
