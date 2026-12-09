import { Component, computed, input } from '@angular/core';

/**
 * Cuadro con un número grande. Se usa sobre un <div class="kpi">:
 * <div class="kpi" app-kpi-card etiqueta="Vendido hoy" [valor]="..." detalle="8 ventas"></div>
 */
@Component({
  selector: '[app-kpi-card]',
  templateUrl: './kpi-card.html',
})
export class KpiCard {
  readonly etiqueta = input.required<string>();
  readonly valor = input.required<string>();
  readonly detalle = input<string>('');
  /** Si el valor es plata ("$ 9.200"), se separa el signo para mostrarlo más chico. */
  protected readonly plata = computed(() => {
    const m = /^(-?)\$\s*(.+)$/.exec(this.valor());
    return m ? { menos: m[1] ? '−' : '', num: m[2] } : null;
  });
}
