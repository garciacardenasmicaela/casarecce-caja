import { Component, computed, effect, inject, signal } from '@angular/core';
import { EventoFila } from '../../components/evento-fila/evento-fila';
import { Icono } from '../../components/icono/icono';
import { Tutorial } from '../../components/tutorial/tutorial';
import { FormImprevisto } from '../../components/ventanas/form-imprevisto/form-imprevisto';
import { FormRemanente } from '../../components/ventanas/form-remanente/form-remanente';
import { FormTerminarProd } from '../../components/ventanas/form-terminar-prod/form-terminar-prod';
import { VerJornada } from '../../components/ventanas/ver-jornada/ver-jornada';
import { alcanza, maximoPosible, necesidades } from '../../core/calculos';
import { CATEGORIAS, Categoria, Insumo, Jornada, PasoTutorial, Producto, Receta } from '../../core/models';
import { cajasConRemanente, sueltoTxt } from '../../core/remanentes';
import { DIAS, conMayuscula, horaMinutos } from '../../core/utils/fechas';
import { cantTxt, num, plural } from '../../core/utils/formatos';
import { DatosService } from '../../services/datos.service';
import { UiService } from '../../services/ui.service';
import { Pesos } from '../../shared/pesos/pesos';
import { Tramo, VerMas } from '../../shared/ver-mas/ver-mas';

/** Lo que devuelve la base al registrar una producción. */
interface Respuesta {
  unidades: number;
  costo: number;
  preparado?: { nombre: string; unidad: Insumo['unidad']; cantidad: number }[];
}

interface FilaPlan {
  i: Insumo;
  need: number;
  tiene: number;
  queda: number;
  ok: boolean;
}

/** Algo que se puede fabricar (una preparación propia o un producto). */
interface ItemCatalogo {
  rid: string;
  nombre: string;
  prep: boolean;
  cat: 'prep' | Categoria;
  catNombre: string;
  /** Lo que rinde una tanda (en kg o en cajas). */
  tanda: number;
  tandaTxt: string;
  unidad: string;
  cu: number;
}

/** Lo que se puso a hacer, para anotar después lo que salió y lo que sobró. */
interface ItemPlan {
  rid: string;
  nombre: string;
  prep: boolean;
  /** "cajas", "kg"… */
  unidad: string;
  puesto: number;
  producto?: Producto;
}

/**
 * Producción. No todos los días se produce: se inicia la producción del día, se fabrica
 * (qué hacer → revisar y anotar lo que salió → listo), se anotan remanentes y desperdicios,
 * y se termina. Cada día queda guardado para verlo después.
 */
@Component({
  selector: 'app-produccion',
  imports: [VerMas, Icono, Tutorial, Pesos, EventoFila],
  templateUrl: './produccion.html',
  styleUrl: './produccion.scss',
})
export class Produccion {
  protected readonly tramoHoy = new Tramo(10);
  protected readonly tramoRem = new Tramo(10);
  protected readonly tramoDias = new Tramo(10);

  protected readonly datos = inject(DatosService);
  private readonly ui = inject(UiService);

  protected readonly pasos = ['Qué fabricar', 'Anotar lo que salió', 'Listo'];
  protected readonly paso = signal(1);
  /** recetaId → lo que se pone a hacer */
  protected readonly plan = signal<Record<string, number>>({});
  /** recetaId → lo que salió de verdad (vacío = lo mismo que se puso a hacer) */
  protected readonly salio = signal<Record<string, string>>({});
  /** recetaId → planchas o unidades sueltas que sobraron */
  protected readonly sobro = signal<Record<string, string>>({});
  protected readonly hecho = signal<{ t: number; puesto: number; salio: number; costo: number; preparado: string } | null>(null);
  protected readonly cantTxt = cantTxt;
  protected readonly plural = plural;
  protected readonly hora = horaMinutos;
  protected readonly sueltoTxt = sueltoTxt;
  protected readonly cajasConRemanente = cajasConRemanente;

  // ---------- El día de producción ----------
  protected readonly jornada = this.datos.jornadaHoy;
  protected readonly abierta = computed(() => {
    const j = this.jornada();
    return !!j && !j.fin;
  });
  /** Días anteriores (y hoy, si ya terminó). */
  protected readonly dias = computed(() => this.datos.jornadas().filter((j) => j.fin || j.dia !== this.datos.hoy()));

  protected diaTxt(j: Jornada): string {
    const [y, m, d] = j.dia.split('-').map(Number);
    const f = new Date(y, m - 1, d);
    return `${conMayuscula(DIAS[f.getDay()])} ${d}/${m}`;
  }
  protected horarioTxt(j: Jornada): string {
    return `${horaMinutos(j.inicio)} a ${j.fin ? horaMinutos(j.fin) : '…'}`;
  }

  protected iniciarDia(): void {
    const reabrir = !!this.jornada()?.fin;
    this.ui.confirmar({
      titulo: reabrir ? '¿Seguir con la producción de hoy?' : '¿Iniciar la producción de hoy?',
      html: reabrir
        ? 'Se vuelve a abrir la producción de hoy para anotar más cosas. Queda registrado.'
        : 'Queda anotado que hoy se produce y a qué hora empezó. Todo lo que se fabrique, sobre o se tire hasta que la termines queda en este día.',
      si: reabrir ? 'Sí, seguir' : 'Sí, iniciar',
      accion: () =>
        this.ui.intentar(() => this.datos.ejecutar('iniciar_produccion'), reabrir ? 'Producción reabierta' : 'Producción de hoy iniciada'),
    });
  }
  protected terminarDia(): void {
    this.ui.abrir(FormTerminarProd);
  }
  protected verDia(j: Jornada): void {
    this.ui.abrir(VerJornada, { jornada: j }, true);
  }

  // ---------- Qué fabricar ----------
  // ---------- Elegir qué fabricar (como en la caja: buscar, filtrar y tocar) ----------
  protected readonly busqueda = signal('');
  protected readonly filtro = signal<'todo' | 'prep' | Categoria>('todo');
  protected readonly tramoCat = new Tramo(12);
  private readonly _reiniciarCat = effect(() => {
    this.busqueda();
    this.filtro();
    this.tramoCat.reiniciar();
  });

  /** Todo lo que se puede fabricar: primero la producción propia, después los productos. */
  protected readonly catalogo = computed<ItemCatalogo[]>(() => {
    const items: ItemCatalogo[] = [];
    for (const r of this.datos.recetas()) {
      const i = this.datos.ins(r.ins);
      const p = this.datos.prod(r.prod);
      if (i) {
        const unidad = i.unidad === 'u' ? 'unid.' : i.unidad;
        items.push({
          rid: r.id,
          nombre: i.nombre,
          prep: true,
          cat: 'prep',
          catNombre: 'Producción propia',
          tanda: r.rinde,
          tandaTxt: cantTxt(r.rinde, i.unidad),
          unidad,
          cu: this.datos.costoUnidad(r),
        });
      } else if (p) {
        items.push({
          rid: r.id,
          nombre: p.nombre,
          prep: false,
          cat: p.categoria,
          catNombre: CATEGORIAS[p.categoria] ?? '',
          tanda: r.rinde,
          tandaTxt: `${r.rinde} ${plural(p.unidad, r.rinde)}`,
          unidad: plural(p.unidad, 2),
          cu: this.datos.costoUnidad(r),
        });
      }
    }
    return items.sort((a, b) => Number(a.prep === false) - Number(b.prep === false) || a.nombre.localeCompare(b.nombre));
  });
  protected readonly filtros = computed(() => {
    const c = this.catalogo();
    const lista: { id: 'todo' | 'prep' | Categoria; nombre: string; cant: number }[] = [
      { id: 'todo', nombre: 'Todo', cant: c.length },
      { id: 'prep', nombre: 'Producción propia', cant: c.filter((x) => x.prep).length },
      ...(Object.entries(CATEGORIAS) as [Categoria, string][]).map(([id, nombre]) => ({
        id,
        nombre,
        cant: c.filter((x) => x.cat === id).length,
      })),
    ];
    return lista.filter((f) => f.id === 'todo' || f.cant > 0);
  });
  protected readonly visibles = computed(() => {
    const f = this.filtro();
    const palabras = this.busqueda().toLowerCase().split(/\s+/).filter(Boolean);
    return this.catalogo().filter(
      (x) => (f === 'todo' || x.cat === f) && palabras.every((w) => `${x.nombre} ${x.catNombre}`.toLowerCase().includes(w)),
    );
  });
  /** Lo que se tocó para fabricar (en orden). La cantidad la escribe la persona: no se completa sola. */
  protected readonly seleccion = signal<readonly string[]>([]);
  protected readonly elegidos = computed(() => {
    const plan = this.plan();
    const porId = new Map(this.catalogo().map((x) => [x.rid, x]));
    return this.seleccion()
      .map((rid) => porId.get(rid))
      .filter((x): x is ItemCatalogo => !!x)
      .map((x) => {
        const r = this.datos.receta(x.rid)!;
        const q = plan[x.rid] ?? 0;
        // Hasta cuánto alcanza la mercadería (contando masas y rellenos que se pueden hacer en el momento)
        const tope = maximoPosible(r, this.datos.insumos(), this.datos.recetas(), r.ins ? 0.1 : 1);
        return { ...x, q, tope, costo: q * x.cu, falta: q > tope + 1e-9 ? this.faltantes([[r, q]]) : [] };
      });
  });
  /** Lo elegido que todavía no tiene cantidad. */
  protected readonly sinCantidad = computed(() => this.elegidos().filter((x) => !(x.q > 0)).length);
  protected readonly faltanJuntos = computed(() =>
    this.calc()
      .filas.filter((f) => !f.ok)
      .map((f) => `${cantTxt(-f.queda, f.i.unidad)} de ${f.i.nombre}`),
  );
  protected readonly hayRojo = computed(() => this.elegidos().some((x) => x.falta.length > 0));
  protected readonly puedeSeguir = computed(() => !this.calc().vacio && !this.sinCantidad() && this.calc().alcanza);

  /** "2 kg de Harina", "12 unid. de Huevo"… lo que falta para un plan. */
  private faltantes(plan: [Receta, number][]): string[] {
    const n = necesidades(plan, this.datos.insumos(), this.datos.recetas());
    return Object.entries(n.uso)
      .map(([iid, q]) => ({ i: this.datos.ins(iid)!, q }))
      .filter((x) => x.i && x.i.stock - x.q < -1e-9)
      .map((x) => `${cantTxt(x.q - x.i.stock, x.i.unidad)} de ${x.i.nombre}`);
  }

  /** Tocar una tarjeta: se agrega a "Lo que vas a hacer" (o se saca si ya estaba). */
  protected elegir(x: ItemCatalogo): void {
    if (this.seleccion().includes(x.rid)) this.quitar(x.rid);
    else this.seleccion.update((s) => [...s, x.rid]);
  }
  protected quitar(rid: string): void {
    this.seleccion.update((s) => s.filter((id) => id !== rid));
    this.escribir(rid, '0');
  }
  /** Los botones − y + suman o restan de a 1 (caja o kg). */
  protected sumar(rid: string, signo: 1 | -1): void {
    const n = Math.max(0, (this.plan()[rid] ?? 0) + signo);
    this.escribir(rid, String(n).replace('.', ','));
  }

  /** Qué se necesita para el plan y si alcanza con el stock (las preparaciones que faltan se hacen en el momento). */
  protected readonly calc = computed(() => {
    const plan: [Receta, number][] = [];
    let unidades = 0;
    for (const [rid, u] of Object.entries(this.plan())) {
      const r = this.datos.receta(rid);
      if (!r || !(u > 0)) continue;
      plan.push([r, u]);
      if (r.prod) unidades += u;
    }
    const n = necesidades(plan, this.datos.insumos(), this.datos.recetas());
    let costo = 0;
    const filas: FilaPlan[] = Object.entries(n.uso)
      .map(([iid, q]) => {
        const i = this.datos.ins(iid)!;
        costo += q * this.datos.costoInsumo(iid);
        return { i, need: q, tiene: i.stock, queda: Math.abs(i.stock - q) < 1e-9 ? 0 : i.stock - q, ok: i.stock - q > -1e-9 };
      })
      .sort((a, b) => Number(a.ok) - Number(b.ok) || a.i.nombre.localeCompare(b.i.nombre));
    const preparar = Object.entries(n.preparar).map(([rid, q]) => {
      const i = this.datos.ins(this.datos.receta(rid)?.ins);
      return { nombre: i?.nombre ?? '—', cant: cantTxt(q, i?.unidad ?? 'kg') };
    });
    return { filas, preparar, costo, unidades, alcanza: alcanza(n, this.datos.insumos()), vacio: plan.length === 0 };
  });
  protected readonly faltan = computed(() => this.calc().filas.filter((f) => !f.ok));

  /** Lo que se puso a hacer, en orden: primero la producción propia y después los productos. */
  protected readonly items = computed<ItemPlan[]>(() =>
    Object.entries(this.plan())
      .filter(([, u]) => u > 0)
      .map(([rid, puesto]) => {
        const r = this.datos.receta(rid);
        const i = this.datos.ins(r?.ins);
        const p = this.datos.prod(r?.prod);
        return i
          ? { rid, nombre: i.nombre, prep: true, unidad: i.unidad === 'u' ? 'unid.' : i.unidad, puesto }
          : { rid, nombre: p?.nombre ?? '—', prep: false, unidad: plural(p?.unidad ?? 'unidad', puesto), puesto, producto: p };
      })
      .sort((a, b) => Number(a.prep === false) - Number(b.prep === false) || a.nombre.localeCompare(b.nombre)),
  );

  protected readonly hoy = computed(() => {
    return this.datos
      .eventosHoy()
      .filter((e) => e.tipo === 'prod' || e.tipo === 'imprevisto')
      .reverse();
  });

  // ---------- Remanentes ----------
  protected readonly remanentes = computed(() => this.datos.productos().filter((p) => p.remanente > 0));

  protected armar(p: Producto): void {
    const n = cajasConRemanente(p);
    if (!n) return;
    this.ui.confirmar({
      titulo: `¿Armar ${n} ${plural(p.unidad, n)}?`,
      html: `Se usan ${sueltoTxt(n * p.porCaja!, p.suelto)} del remanente de <b>${p.nombre}</b> y se suman ${n} ${plural(p.unidad, n)} al stock.`,
      si: 'Sí, armar',
      accion: () =>
        this.ui.intentar(() => this.datos.ejecutar('armar_cajas', { p_producto: p.id, p_cajas: n }), `${n} ${plural(p.unidad, n)} armadas`),
    });
  }
  protected sacar(p: Producto): void {
    this.ui.abrir(FormRemanente, { producto: p });
  }

  protected escribir(rid: string, texto: string): void {
    const r = this.datos.receta(rid);
    const v = Math.max(0, num(texto) || 0);
    // Los productos van por unidad entera; las preparaciones, en kg / l con decimales
    const n = r?.ins ? Math.round(v * 1000) / 1000 : Math.floor(v);
    this.plan.update((p) => {
      const nuevo = { ...p };
      if (n) nuevo[rid] = n;
      else delete nuevo[rid];
      return nuevo;
    });
  }
  protected poner(rid: string, n: number): void {
    this.plan.update((p) => ({ ...p, [rid]: n }));
  }
  protected readonly cantTope = (x: { prep: boolean; tope: number; unidad: string }) =>
    x.prep ? cantTxt(x.tope, x.unidad === 'unid.' ? 'u' : x.unidad) : `${x.tope} ${x.unidad}`;
  protected anotar(campo: 'salio' | 'sobro', rid: string, texto: string): void {
    this[campo].update((v) => ({ ...v, [rid]: texto }));
  }

  /** Lo que salió de un ítem (si no se anotó nada, lo mismo que se puso a hacer). */
  protected salioDe(x: ItemPlan): number {
    const t = this.salio()[x.rid];
    return t == null || t.trim() === '' ? x.puesto : Math.max(0, num(t) || 0);
  }
  protected readonly errores = computed(() => {
    const e: string[] = [];
    for (const x of this.items()) {
      const t = this.salio()[x.rid];
      if (t != null && t.trim() !== '' && (isNaN(num(t)) || num(t) < 0)) e.push(`Revisá lo que salió de ${x.nombre}`);
      else if (!x.prep && !Number.isInteger(this.salioDe(x))) e.push(`De ${x.nombre} poné unidades enteras`);
      const s = this.sobro()[x.rid];
      if (s != null && s.trim() !== '' && (isNaN(num(s)) || num(s) < 0)) e.push(`Revisá el remanente de ${x.nombre}`);
    }
    return e;
  });

  protected registrar(): void {
    if (this.errores().length) return;
    this.ui.confirmar({
      titulo: '¿Registrar la producción?',
      html: 'Se descuenta la mercadería que se puso a hacer y entra al stock lo que salió. Lo que sobró suelto queda en remanentes.',
      si: 'Sí, registrar',
      accion: () => this.enviar(),
    });
  }

  /** La base revisa que alcance, descuenta la mercadería y suma lo que salió, todo junto. */
  private async enviar(): Promise<void> {
    if (!this.calc().alcanza) return;
    const items = this.items();
    const plan = items.map((x) => ({
      receta_id: x.rid,
      unidades: x.puesto,
      real: this.salioDe(x),
      remanente: x.prep ? 0 : Math.max(0, num(this.sobro()[x.rid] ?? '') || 0),
    }));
    let r: Respuesta | null = null;
    const ok = await this.ui.intentar(async () => {
      r = await this.datos.ejecutar<Respuesta>('registrar_produccion', { p: plan });
    }, 'Producción registrada y stock actualizado');
    if (ok && r) {
      const h = r as Respuesta;
      const preparado = (h.preparado ?? []).map((x) => `${cantTxt(Number(x.cantidad), x.unidad)} de ${x.nombre}`).join(', ');
      const prods = items.filter((x) => !x.prep);
      this.hecho.set({
        t: Date.now(),
        puesto: prods.reduce((s, x) => s + x.puesto, 0),
        salio: Number(h.unidades),
        costo: Number(h.costo),
        preparado,
      });
      this.plan.set({});
      this.seleccion.set([]);
      this.salio.set({});
      this.sobro.set({});
      this.paso.set(3);
    }
  }

  protected nueva(): void {
    this.paso.set(1);
    this.plan.set({});
    this.seleccion.set([]);
    this.salio.set({});
    this.sobro.set({});
    this.hecho.set(null);
  }

  protected imprevisto(): void {
    this.ui.abrir(FormImprevisto);
  }

  protected readonly tutorial: PasoTutorial[] = [
    ['Iniciar la producción', 'Los días que se produce, tocá “Iniciar producción de hoy”. Queda anotado el día y la hora.'],
    [
      '1 · Qué fabricar',
      'Como en la caja: buscá o filtrá, y tocá lo que vas a hacer. A la derecha escribí cuánto querés fabricar: te dice cuánto gastás y hasta cuánto te alcanza. Si no alcanza, se pone en rojo con lo que falta.',
    ],
    [
      '2 · Anotar lo que salió',
      'La máquina nunca da justo: anotá cuántas cajas salieron de verdad y cuántas planchas o unidades sobraron sueltas (remanente).',
    ],
    ['Remanentes', 'Con lo que sobra se arman cajas cuando alcanza (“Armar cajas”), o se saca si se vendió suelto o se tiró.'],
    ['Desperdicio', 'Si se tiró masa, relleno o mercadería, “Registrar desperdicio”: se resta del stock y queda en el día.'],
    [
      'Terminar',
      'Al final tocá “Terminar producción”. En “Días de producción” ves todo lo de cada día: lo que salió, lo que se usó y lo que se tiró.',
    ],
  ];
}
