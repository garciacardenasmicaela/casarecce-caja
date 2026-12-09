import { Component, computed, inject, signal } from '@angular/core';
import { EventoFila } from '../../components/evento-fila/evento-fila';
import { Icono } from '../../components/icono/icono';
import { Tutorial } from '../../components/tutorial/tutorial';
import { FormImprevisto } from '../../components/ventanas/form-imprevisto/form-imprevisto';
import { alcanza, maximoPosible, necesidades } from '../../core/calculos';
import { Insumo, PasoTutorial, Receta } from '../../core/models';
import { horaMinutos } from '../../core/utils/fechas';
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

/** Día de producción en 3 pasos: qué fabricar, revisar si alcanza la mercadería y listo. */
@Component({
  selector: 'app-produccion',
  imports: [VerMas, Icono, Tutorial, Pesos, EventoFila],
  templateUrl: './produccion.html',
  styleUrl: './produccion.scss',
})
export class Produccion {
  /** Se muestran de a 15. */
  protected readonly tramo = new Tramo(15);
  /** Se muestran de a 10. */
  protected readonly tramoHoy = new Tramo(10);

  protected readonly datos = inject(DatosService);
  private readonly ui = inject(UiService);

  protected readonly pasos = ['Qué fabricar', 'Revisar', 'Listo'];
  protected readonly paso = signal(1);
  /** recetaId → unidades a fabricar */
  protected readonly plan = signal<Record<string, number>>({});
  protected readonly hecho = signal<{ t: number; unidades: number; costo: number; preparado: string } | null>(null);
  protected readonly cantTxt = cantTxt;
  protected readonly plural = plural;
  protected readonly hora = horaMinutos;

  /** Productos para vender, con para cuántos alcanza la mercadería y cuánto cuesta cada uno. */
  protected readonly recetas = computed(() => {
    return this.datos
      .recetas()
      .filter((r) => this.datos.prod(r.prod))
      .map((r) => ({ r, p: this.datos.prod(r.prod)!, max: this.maxPosible(r), cu: this.datos.costoUnidad(r) }))
      .sort((a, b) => a.p.nombre.localeCompare(b.p.nombre));
  });

  /** Preparaciones propias (masa, salsa…): se pueden hacer por adelantado, en kg / l. */
  protected readonly preparaciones = computed(() => {
    return this.datos
      .recetas()
      .filter((r) => this.datos.ins(r.ins))
      .map((r) => {
        const i = this.datos.ins(r.ins)!;
        return { r, i, max: this.maxPosible(r), cu: this.datos.costoUnidad(r), unidad: i.unidad === 'u' ? 'unid.' : i.unidad };
      })
      .sort((a, b) => a.i.nombre.localeCompare(b.i.nombre));
  });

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

  protected readonly hoy = computed(() => {
    return this.datos
      .eventosHoy()
      .filter((e) => e.tipo === 'prod' || e.tipo === 'imprevisto')
      .reverse();
  });

  /** Para cuánto alcanza la mercadería (contando las preparaciones que se pueden hacer en el momento). */
  private maxPosible(r: Receta): number {
    return maximoPosible(r, this.datos.insumos(), this.datos.recetas(), r.ins ? 0.1 : 1);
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

  protected empezar(): void {
    this.ui.confirmar({
      titulo: '¿Empezar la producción?',
      html: 'Se descuenta la mercadería y se suman los productos al stock. Queda anotado con la hora de ahora.',
      si: 'Sí, empezar',
      accion: () => this.iniciar(),
    });
  }

  /** La base revisa que alcance, descuenta la mercadería y suma los productos, todo junto. */
  private async iniciar(): Promise<void> {
    if (!this.calc().alcanza) return;
    const plan = Object.entries(this.plan())
      .filter(([, u]) => u > 0)
      .map(([receta_id, unidades]) => ({ receta_id, unidades }));
    let r: Respuesta | null = null;
    const ok = await this.ui.intentar(async () => {
      r = await this.datos.ejecutar<Respuesta>('registrar_produccion', { p: plan });
    }, 'Producción registrada y stock actualizado');
    if (ok && r) {
      const hecho = r as Respuesta;
      const preparado = (hecho.preparado ?? []).map((x) => `${cantTxt(Number(x.cantidad), x.unidad)} de ${x.nombre}`).join(', ');
      this.hecho.set({ t: Date.now(), unidades: Number(hecho.unidades), costo: Number(hecho.costo), preparado });
      this.plan.set({});
      this.paso.set(3);
    }
  }

  protected nueva(): void {
    this.paso.set(1);
    this.plan.set({});
    this.hecho.set(null);
  }

  protected imprevisto(): void {
    this.ui.abrir(FormImprevisto);
  }

  protected readonly tutorial: PasoTutorial[] = [
    [
      '1 · Qué fabricar',
      'Escribí cuántas unidades querés de cada producto. Al lado dice para cuántas te alcanza la mercadería y cuánto cuesta cada una. “Máx.” completa lo máximo posible.',
    ],
    [
      'Masas y salsas',
      'Si una receta lleva una preparación propia (masa, salsa fileto…) y no hay suficiente hecha, se prepara en el momento con su receta.',
    ],
    ['2 · Revisar', 'Compara con la mercadería: lo que necesitás, lo que tenés y lo que te queda. Lo que falta, en rojo.'],
    ['3 · Empezar', 'Se descuenta la mercadería, los productos se suman al stock y queda anotado con la hora.'],
    ['Imprevistos', 'Si se cayó o se echó a perder algo, “Registrar un imprevisto”: se resta del stock y queda guardado.'],
  ];
}
