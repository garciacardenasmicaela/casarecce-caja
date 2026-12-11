import { Component, computed, input } from '@angular/core';

const numero = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 });

/** Un monto en pesos con el signo $ más chico que el número: <app-pesos [v]="9200" /> → $ 9.200 */
@Component({
  selector: 'app-pesos',
  // En una sola línea: un salto de línea dentro del template deja un espacio antes del punto que sigue ("$ 9.200 .")
  template: `{{ menos() }}<span class="signo">$</span>{{ num() }}`,
  host: { '[hidden]': 'v() === null || v() === undefined' },
  styles: `
    :host {
      white-space: nowrap;
    }
    .signo {
      font-size: 0.7em;
      margin-right: 0.15em;
    }
  `,
})
export class Pesos {
  readonly v = input<number | null | undefined>();
  private readonly redondo = computed(() => Math.round(this.v() ?? 0));
  protected readonly menos = computed(() => (this.redondo() < 0 ? '−' : ''));
  protected readonly num = computed(() => numero.format(Math.abs(this.redondo())));
}
