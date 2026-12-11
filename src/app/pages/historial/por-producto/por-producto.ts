import { Tramo, VerMas } from '../../../shared/ver-mas/ver-mas';
import { Component, computed, inject } from '@angular/core';
import { EstadoVacio } from '../../../components/estado-vacio/estado-vacio';
import { DatosService } from '../../../services/datos.service';
import { HistorialService } from '../../../services/historial.service';
import { Pesos } from '../../../shared/pesos/pesos';

/** Pestaña "Por producto": fabricado, vendido, ganancia y cuánto se gana por caja. */
@Component({
  selector: 'app-por-producto',
  imports: [Pesos, EstadoVacio, VerMas],
  templateUrl: './por-producto.html',
  styleUrl: './por-producto.scss',
})
export class PorProducto {
  private readonly h = inject(HistorialService);
  private readonly datos = inject(DatosService);

  protected readonly tramo = new Tramo(10);
  protected readonly filas = computed(() =>
    Object.entries(this.h.resumen().porProd)
      .map(([id, x]) => ({ p: this.datos.prod(id)!, ...x }))
      .filter((x) => x.p)
      .sort((a, b) => b.ventas - a.ventas)
      .map((x) => {
        const g = x.ventas - x.costoVend;
        const cu = Math.round(this.datos.costoUnidad(this.datos.recetaDe(x.p.id)));
        const gu = x.p.precio - cu;
        return { ...x, g, cu, gu, pct: Math.round((gu / (x.p.precio || 1)) * 100) };
      }),
  );
}
