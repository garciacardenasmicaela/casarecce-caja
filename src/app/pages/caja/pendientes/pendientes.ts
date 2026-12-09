import { Component, computed, inject } from '@angular/core';
import { EstadoVacio } from '../../../components/estado-vacio/estado-vacio';
import { Icono } from '../../../components/icono/icono';
import { EventoVenta } from '../../../core/models';
import { fechaLarga } from '../../../core/utils/fechas';
import { DatosService } from '../../../services/datos.service';
import { OperacionesService } from '../../../services/operaciones.service';
import { Pesos } from '../../../shared/pesos/pesos';
import { Tramo, VerMas } from '../../../shared/ver-mas/ver-mas';

/** Pestaña "Pendientes": clientes que dejaron seña y les falta pagar el resto. */
@Component({
  selector: 'app-pendientes',
  imports: [VerMas, Pesos, Icono, EstadoVacio],
  templateUrl: './pendientes.html',
})
export class Pendientes {
  /** Se muestran de a 15. */
  protected readonly tramo = new Tramo(15);

  private readonly datos = inject(DatosService);
  protected readonly op = inject(OperacionesService);

  protected readonly lista = computed(() => {
    return [...this.datos.ventasPendientes()].sort((a, b) => a.t - b.t);
  });

  protected detalle(e: EventoVenta): string {
    return e.items.map((i) => `${i.cant} × ${i.nombre ?? this.datos.prod(i.pid)?.nombre ?? '—'}`).join(' · ');
  }
  protected cuando(e: EventoVenta): string {
    const dias = Math.floor((Date.now() - e.t) / 86400e3);
    return `${fechaLarga(new Date(e.t))} · hace ${dias === 0 ? 'unas horas' : dias + (dias === 1 ? ' día' : ' días')}`;
  }
}
