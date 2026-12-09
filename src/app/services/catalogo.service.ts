import { Injectable, computed, inject } from '@angular/core';
import { DatosService } from './datos.service';

/** Productos a la venta en la caja (los mismos de la web, con su stock). Los que no tienen precio no se ofrecen. */
@Injectable({ providedIn: 'root' })
export class CatalogoService {
  private readonly datos = inject(DatosService);
  readonly productos = computed(() => this.datos.productos().filter((p) => p.precio > 0));
}
