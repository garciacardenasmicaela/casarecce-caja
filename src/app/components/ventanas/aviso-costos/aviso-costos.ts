import { Component, computed, inject, input } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { Router } from '@angular/router';
import { Insumo } from '../../../core/models';
import { DatosService } from '../../../services/datos.service';
import { UiService } from '../../../services/ui.service';
import { Pesos } from '../../../shared/pesos/pesos';

/** Aviso cuando sube el costo de una mercadería y alguna receta deja de ganar lo que querés. */
@Component({
  selector: 'app-aviso-costos',
  imports: [Pesos, DecimalPipe],
  templateUrl: './aviso-costos.html',
})
export class AvisoCostos {
  protected readonly datos = inject(DatosService);
  protected readonly ui = inject(UiService);
  private readonly router = inject(Router);
  readonly insumo = input.required<Insumo>();
  readonly antes = input.required<number>();

  protected readonly suba = computed(() => Math.round((this.insumo().costo / this.antes() - 1) * 100));
  protected readonly afectadas = computed(() => afectadas(this.datos, this.insumo()));
  protected nombre(pid?: string): string {
    return this.datos.prod(pid)?.nombre ?? '—';
  }
  protected verRecetas(): void {
    this.ui.cerrar();
    this.router.navigateByUrl('/recetas');
  }
}

function afectadas(datos: DatosService, i: Insumo) {
  return datos.recetasMargenBajo().filter((r) => r.ing.some(([x]) => x === i.id));
}

/** Si el costo subió más de un 3 % y alguna receta quedó con margen bajo, muestra el aviso. */
export function avisarCostos(ui: UiService, datos: DatosService, i: Insumo, antes: number): void {
  if (!(antes > 0) || i.costo <= antes * 1.03 || !afectadas(datos, i).length) return;
  ui.abrir(AvisoCostos, { insumo: i, antes }, true);
}
