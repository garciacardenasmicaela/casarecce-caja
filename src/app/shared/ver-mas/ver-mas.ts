import { Component, computed, input, signal } from '@angular/core';

/**
 * Para listas que pueden crecer mucho: se muestran de a tandas.
 *   protected readonly tramo = new Tramo(20);
 *   @for (x of tramo.de(lista()); ...) { ... }
 *   <app-ver-mas [total]="lista().length" [tramo]="tramo" />
 */
export class Tramo {
  readonly n;
  constructor(readonly paso = 20) {
    this.n = signal(paso);
  }
  de<T>(lista: readonly T[]): readonly T[] {
    return lista.length > this.n() ? lista.slice(0, this.n()) : lista;
  }
  mas(): void {
    this.n.update((v) => v + this.paso);
  }
  /** Volver a mostrar la primera tanda (por ejemplo, al cambiar la búsqueda). */
  reiniciar(): void {
    this.n.set(this.paso);
  }
}

/** Botón "Ver más" con cuántos faltan. No aparece si ya se ve todo. */
@Component({
  selector: 'app-ver-mas',
  template: `@if (total() > tramo().n()) {
    <div class="ver-mas">
      <span class="muted">Mostrando {{ tramo().n() }} de {{ total() }}</span>
      <button type="button" class="btn btn-suave btn-sm" (click)="tramo().mas()">Ver {{ siguientes() }} más</button>
    </div>
  }`,
  styles: `
    .ver-mas {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem 1rem;
      align-items: center;
      justify-content: center;
      margin-top: 0.8rem;
    }
  `,
})
export class VerMas {
  readonly total = input.required<number>();
  readonly tramo = input.required<Tramo>();
  protected readonly siguientes = computed(() => Math.min(this.tramo().paso, this.total() - this.tramo().n()));
}
