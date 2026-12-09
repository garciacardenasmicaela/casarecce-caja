import { Component, computed, input } from '@angular/core';

const numero = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 });

/** Un monto en pesos con el signo $ más chico que el número: <app-pesos [v]="9200" /> → $ 9.200 */
@Component({
  selector: 'app-pesos',
  template: `@if (partes(); as p) {
    {{ p.menos }}<span class="signo">$</span>{{ p.num }}
  }`,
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
  protected readonly partes = computed(() => {
    const v = this.v();
    if (v === null || v === undefined) return null;
    const n = Math.round(v);
    return { menos: n < 0 ? '−' : '', num: numero.format(Math.abs(n)) };
  });
}
