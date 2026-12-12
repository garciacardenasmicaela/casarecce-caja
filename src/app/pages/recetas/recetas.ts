import { Component, computed, effect, inject, signal } from '@angular/core';
import { Icono } from '../../components/icono/icono';
import { Tutorial } from '../../components/tutorial/tutorial';
import { FormReceta } from '../../components/ventanas/form-receta/form-receta';
import { VerReceta } from '../../components/ventanas/ver-receta/ver-receta';
import { PasoTutorial, Producto, Receta } from '../../core/models';
import { FormProducto } from '../../components/ventanas/form-producto/form-producto';
import { plural, pesos } from '../../core/utils/formatos';
import { DatosService } from '../../services/datos.service';
import { UiService } from '../../services/ui.service';
import { Pesos } from '../../shared/pesos/pesos';
import { Tramo, VerMas } from '../../shared/ver-mas/ver-mas';

/** Recetas: cuánto cuesta fabricar cada producto y cuánto se gana. */
@Component({
  selector: 'app-recetas',
  imports: [VerMas, Icono, Tutorial, Pesos],
  templateUrl: './recetas.html',
  styleUrl: './recetas.scss',
})
export class Recetas {
  /** Se muestran de a 12. */
  protected readonly tramo = new Tramo(12);
  /** Se muestran de a 12. */
  protected readonly tramoPrep = new Tramo(12);

  protected readonly datos = inject(DatosService);
  protected readonly plural = plural;
  /** Búsqueda de cada sección (puede haber cientos de recetas). */
  protected readonly buscaProd = signal('');
  protected readonly buscaPrep = signal('');
  private readonly _reiniciar = effect(() => {
    this.buscaProd();
    this.tramo.reiniciar();
  });
  private readonly _reiniciarPrep = effect(() => {
    this.buscaPrep();
    this.tramoPrep.reiniciar();
  });
  private coincide(nombre: string, q: string): boolean {
    const t = nombre.toLowerCase();
    return q
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean)
      .every((w) => t.includes(w));
  }
  private readonly ui = inject(UiService);

  /** Todas las recetas de productos (para contar) y las que coinciden con la búsqueda. */
  protected readonly totalProd = computed(() => this.datos.recetas().filter((r) => this.datos.prod(r.prod)).length);
  protected readonly totalPrep = computed(() => this.datos.recetas().filter((r) => this.datos.ins(r.ins)).length);

  protected readonly tarjetas = computed(() => {
    const q = this.buscaProd();
    return this.datos
      .recetas()
      .filter((r) => this.datos.prod(r.prod) && this.coincide(this.datos.prod(r.prod)!.nombre, q))
      .map((r) => {
        const p = this.datos.prod(r.prod)!;
        const cu = this.datos.costoUnidad(r);
        // Qué masas y rellenos de producción propia lleva
        const lleva = r.ing
          .filter(([id]) => this.datos.recetaDeInsumo(id))
          .map(([id]) => this.datos.ins(id)?.nombre ?? '')
          .filter(Boolean);
        const mg = this.datos.margen(r) * 100;
        return {
          r,
          p,
          cu,
          lleva,
          gan: p.precio - cu,
          mg: Math.round(mg),
          sinPrecio: !p.precio,
          bajo: p.precio > 0 && mg < this.datos.config().margen,
          sugerido: this.datos.precioSugerido(r),
        };
      })
      .sort((a, b) => a.p.nombre.localeCompare(b.p.nombre));
  });

  /** Preparaciones propias (masa, salsa…): quedan como mercadería y se usan en otras recetas. */
  protected readonly preparaciones = computed(() =>
    this.datos
      .recetas()
      .filter((r) => this.datos.ins(r.ins) && this.coincide(this.datos.ins(r.ins)!.nombre, this.buscaPrep()))
      .map((r) => {
        const i = this.datos.ins(r.ins)!;
        const usan = this.datos.recetas().filter((x) => x.ing.some(([id]) => id === i.id)).length;
        return { r, i, cu: this.datos.costoUnidad(r), usan, unidad: i.unidad === 'u' ? 'unidad' : i.unidad };
      })
      .sort((a, b) => a.i.nombre.localeCompare(b.i.nombre)),
  );

  protected ponerPrecio(p: Producto): void {
    this.ui.abrir(FormProducto, { producto: p });
  }

  protected nueva(tipo: 'producto' | 'preparacion' = 'producto'): void {
    this.ui.abrir(FormReceta, { receta: null, tipo }, true);
  }
  protected ver(r: Receta): void {
    this.ui.abrir(VerReceta, { receta: r });
  }
  protected editar(r: Receta): void {
    this.ui.abrir(FormReceta, { receta: r }, true);
  }
  protected usarSugerido(r: Receta): void {
    const p = this.datos.prod(r.prod)!;
    const antes = p.precio;
    const nuevo = this.datos.precioSugerido(r);
    this.ui.intentar(
      async () => {
        await this.datos.escribir((sb) => sb.from('productos').update({ precio: nuevo }).eq('id', p.id));
        this.datos.reg('Cambio de precio', `${p.nombre}: ${pesos(antes)} → ${pesos(nuevo)} (precio sugerido)`, 'precio');
      },
      `Nuevo precio: ${pesos(nuevo)}${p.enWeb ? ' (también en la web)' : ''}`,
      false,
    );
  }

  protected readonly tutorial: PasoTutorial[] = [
    ['Leé cada tarjeta', 'Cuántas unidades salen de una tanda, cuánto cuesta fabricar una, a cuánto se vende y cuánto se gana.'],
    [
      'Margen bajo',
      'Si una receta gana menos de lo que querés, aparece la etiqueta amarilla con un precio sugerido y un botón para usarlo.',
    ],
    ['Ver y editar', '“Ver receta” muestra cada ingrediente con su cantidad exacta. “Editar” cambia cantidades o precio y recalcula.'],
    [
      '1 · Producción propia',
      'Arriba: masas, rellenos, merengue… Se hacen con mercadería y quedan guardadas en kg para usarlas en los productos.',
    ],
    [
      '2 · Productos',
      'Abajo: lo que se vende. Se arman con la producción propia (masa y relleno). Cada tarjeta dice qué lleva, cuánto cuesta y cuánto se gana.',
    ],
  ];
}
