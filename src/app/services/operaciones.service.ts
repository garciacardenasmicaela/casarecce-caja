import { Injectable, inject } from '@angular/core';
import { AnularVenta } from '../components/ventanas/anular-venta/anular-venta';
import { CobrarSaldo } from '../components/ventanas/cobrar-saldo/cobrar-saldo';
import { FormFondo } from '../components/ventanas/form-fondo/form-fondo';
import { VerTicket } from '../components/ventanas/ver-ticket/ver-ticket';
import { EventoVenta } from '../core/models';
import { DatosService } from './datos.service';
import { HistorialService } from './historial.service';
import { SesionService } from './sesion.service';
import { UiService } from './ui.service';

/** Acciones sobre las ventas que se usan desde varias pantallas (Caja, Historial). */
@Injectable({ providedIn: 'root' })
export class OperacionesService {
  private readonly datos = inject(DatosService);
  private readonly historial = inject(HistorialService);
  private readonly sesion = inject(SesionService);
  private readonly ui = inject(UiService);

  /** Una venta por su id: de estos días o del período que muestra el historial. */
  buscarVenta(id?: string): EventoVenta | undefined {
    return this.datos.venta(id) ?? this.historial.venta(id);
  }

  verTicket(id: string): void {
    this.ui.abrir(VerTicket, { id });
  }

  cobrarSaldo(id: string): void {
    if (this.sinEnviar(id)) return;
    this.ui.abrir(CobrarSaldo, { id });
  }

  cargarFondo(): void {
    this.ui.abrir(FormFondo);
  }

  /** Anular una venta: lo autoriza el dueño. No se puede si el día ya se cerró. */
  anular(id: string): void {
    const e = this.buscarVenta(id);
    if (!e || e.anulada || this.sinEnviar(id)) return;
    if (this.datos.diaCerrado(e.t)) return this.ui.avisar('Ese día ya está cerrado: no se puede modificar');
    if (e.saldada) return this.ui.avisar('Esta venta ya se terminó de cobrar: no se puede anular desde acá');
    this.sesion.requerirDueno('Anular una venta', (clave) => this.ui.abrir(AnularVenta, { id, claveDueno: clave }));
  }

  /** Venta hecha sin internet que todavía no llegó a la base: no se puede tocar hasta que llegue. */
  private sinEnviar(id: string): boolean {
    if (!this.buscarVenta(id)?.pendiente) return false;
    this.ui.avisar('Esta venta se hizo sin internet y todavía no se mandó. Esperá a que vuelva la conexión.');
    return true;
  }

  /** Se puede anular desde la lista (no anulada, no saldada y el día abierto). */
  anulable(id?: string): boolean {
    const e = this.buscarVenta(id);
    return !!e && !e.pendiente && !e.anulada && !e.saldada && !this.datos.diaCerrado(e.t);
  }
}
