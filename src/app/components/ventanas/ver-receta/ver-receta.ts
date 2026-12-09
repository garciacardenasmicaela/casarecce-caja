import { Component, computed, inject, input } from '@angular/core';
import { Receta } from '../../../core/models';
import { cantTxt, plural } from '../../../core/utils/formatos';
import { DatosService } from '../../../services/datos.service';
import { UiService } from '../../../services/ui.service';
import { Icono } from '../../icono/icono';
import { FormReceta } from '../form-receta/form-receta';
import { Pesos } from '../../../shared/pesos/pesos';

/** Muestra una receta con cada ingrediente, su cantidad exacta y lo que cuesta. */
@Component({
  selector: 'app-ver-receta',
  imports: [Pesos, Icono],
  templateUrl: './ver-receta.html',
})
export class VerReceta {
  protected readonly datos = inject(DatosService);
  protected readonly ui = inject(UiService);
  readonly receta = input.required<Receta>();

  /** Nombre y unidad de lo que hace la receta (un producto o una preparación propia). */
  protected readonly hace = computed(() => {
    const r = this.receta();
    const i = this.datos.ins(r.ins);
    if (i) return { nombre: i.nombre, rinde: cantTxt(r.rinde, i.unidad), una: i.unidad === 'u' ? 'unidad' : i.unidad };
    const p = this.datos.prod(r.prod);
    return { nombre: p?.nombre ?? '—', rinde: `${r.rinde} ${plural(p?.unidad ?? 'unidad', r.rinde)}`, una: p?.unidad ?? 'unidad' };
  });
  protected readonly filas = computed(() =>
    this.receta().ing.map(([id, q]) => {
      const i = this.datos.ins(id);
      const prep = !!this.datos.recetaDeInsumo(id);
      return {
        nombre: (i?.nombre ?? '—') + (prep ? ' (preparación propia)' : ''),
        cant: cantTxt(q, i?.unidad ?? 'u'),
        costo: q * this.datos.costoInsumo(id),
      };
    }),
  );

  protected editar(): void {
    this.ui.abrir(FormReceta, { receta: this.receta() }, true);
  }
}
