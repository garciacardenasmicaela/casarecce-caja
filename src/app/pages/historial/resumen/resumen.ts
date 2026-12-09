import { Component, computed, inject } from '@angular/core';
import { Icono } from '../../../components/icono/icono';
import { KpiCard } from '../../../components/kpi-card/kpi-card';
import { pesos } from '../../../core/utils/formatos';
import { DatosService } from '../../../services/datos.service';
import { HistorialService } from '../../../services/historial.service';
import { CierrePeriodo } from '../cierre-periodo/cierre-periodo';
import { Pesos } from '../../../shared/pesos/pesos';

/** Pestaña "Resumen": vendiste, gastaste, ganancia, gráfico y lo que más se vendió. */
@Component({
  selector: 'app-resumen-periodo',
  imports: [KpiCard, Pesos, CierrePeriodo, Icono],
  templateUrl: './resumen.html',
  styleUrl: './resumen.scss',
})
export class ResumenPeriodo {
  protected readonly h = inject(HistorialService);
  private readonly datos = inject(DatosService);

  protected readonly R = this.h.resumen;
  protected readonly vendiste = computed(() => pesos(this.R().ventas));
  protected readonly cantVentas = computed(() => `${this.R().nVentas} ${this.R().nVentas === 1 ? 'venta' : 'ventas'}`);
  protected readonly gastaste = computed(() => pesos(this.R().compras));
  protected readonly pctGasto = computed(() =>
    this.R().ventas ? `${Math.round((this.R().compras / this.R().ventas) * 100)}% de lo vendido` : 'harina, huevos, etc.',
  );
  protected readonly ganancia = computed(() => pesos(this.R().ganancia));
  protected readonly unidadesProd = computed(() =>
    this.h
      .eventos()
      .filter((e) => e.tipo === 'prod')
      .reduce((a, e) => a + e.unidades!, 0),
  );

  protected readonly barras = computed(() => {
    const bs = this.h.tramos();
    const mx = Math.max(1, ...bs.map((b) => Math.max(b.v, b.g)));
    return bs.map((b) => ({ ...b, hv: (b.v / mx) * 100, hg: (b.g / mx) * 100 }));
  });

  protected readonly top = computed(() =>
    Object.entries(this.R().porProd)
      .map(([id, x]) => ({ p: this.datos.prod(id), ...x }))
      .filter((x) => x.p && x.vend > 0)
      .sort((a, b) => b.ventas - a.ventas)
      .slice(0, 3),
  );

  protected readonly pesos = pesos;
}
