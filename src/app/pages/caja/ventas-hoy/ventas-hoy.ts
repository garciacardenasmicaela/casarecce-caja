import { porMedioDe } from '../../../core/calculos';
import { Component, computed, inject } from '@angular/core';
import { Router } from '@angular/router';
import { EstadoVacio } from '../../../components/estado-vacio/estado-vacio';
import { EventoFila } from '../../../components/evento-fila/evento-fila';
import { Icono } from '../../../components/icono/icono';
import { KpiCard } from '../../../components/kpi-card/kpi-card';
import { MEDIOS } from '../../../core/models';
import { inicioDia, isoDia, sumaDias } from '../../../core/utils/fechas';
import { pesos } from '../../../core/utils/formatos';
import { DatosService } from '../../../services/datos.service';
import { HistorialService } from '../../../services/historial.service';
import { OperacionesService } from '../../../services/operaciones.service';
import { SesionService } from '../../../services/sesion.service';
import { PesosPipe } from '../../../shared/pipes/pesos.pipe';
import { Pesos } from '../../../shared/pesos/pesos';
import { Tramo, VerMas } from '../../../shared/ver-mas/ver-mas';

/** Pestaña "Ventas de hoy": total del día, lo cobrado por medio de pago y cada venta. */
@Component({
  selector: 'app-ventas-hoy',
  imports: [VerMas, Pesos, KpiCard, EstadoVacio, EventoFila, Icono, PesosPipe],
  templateUrl: './ventas-hoy.html',
})
export class VentasHoy {
  /** Se muestran de a 20. */
  protected readonly tramo = new Tramo(20);

  private readonly datos = inject(DatosService);
  private readonly historial = inject(HistorialService);
  private readonly router = inject(Router);
  protected readonly sesion = inject(SesionService);
  protected readonly op = inject(OperacionesService);

  private readonly kAyer = computed(() => isoDia(sumaDias(new Date(this.datos.hoy() + 'T00:00'), -1)));
  protected readonly ayer = computed(() => {
    return this.datos.cierres().dias[this.kAyer()] ?? null;
  });
  protected readonly hoy = computed(() => {
    return this.datos.ventasDeHoy();
  });
  protected readonly total = computed(() => pesos(this.hoy().reduce((a, e) => a + e.total, 0)));
  protected readonly web = computed(() =>
    this.hoy()
      .filter((e) => e.origen === 'web')
      .reduce((a, e) => a + e.total, 0),
  );
  protected readonly porMedio = computed(() => {
    const pm = porMedioDe(this.datos.eventosHoy());
    return MEDIOS.map((m) => ({
      etiqueta: `Cobrado en ${m.nombre}`,
      valor: pesos(pm[m.id].m),
      detalle: `${pm[m.id].n} ${pm[m.id].n === 1 ? 'venta' : 'ventas'}`,
    }));
  });
  protected readonly pendiente = computed(() => {
    return this.datos.ventasPendientes().reduce((a, e) => a + (e.saldo ?? 0), 0);
  });
  protected readonly lista = computed(() => {
    return this.datos
      .eventosHoy()
      .filter((e) => e.tipo === 'venta' || e.tipo === 'cobro')
      .reverse();
  });

  protected verAyer(): void {
    this.historial.ir('dia', sumaDias(inicioDia(new Date()), -1));
    this.router.navigateByUrl('/historial');
  }
}
