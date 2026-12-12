import { Component, computed, inject, input } from '@angular/core';
import { medioTxt, pagosDe } from '../../core/calculos';
import { Evento, EventoCobro, EventoCompra, EventoImprevisto, EventoMerma, EventoProd, EventoVenta } from '../../core/models';
import { cantTxt } from '../../core/utils/formatos';
import { sueltoTxt } from '../../core/remanentes';
import { diaMes, horaMinutos } from '../../core/utils/fechas';
import { DatosService } from '../../services/datos.service';
import { Pesos } from '../../shared/pesos/pesos';

/**
 * Una fila de la lista de movimientos (venta, producción, compra, imprevisto…).
 * Se usa sobre un <li>. Los botones (Ticket, Anular) se ponen adentro con <ng-content>.
 */
@Component({
  selector: '[app-evento-fila]',
  imports: [Pesos],
  templateUrl: './evento-fila.html',
  host: { '[class.anulada]': 'anulada()' },
})
export class EventoFila {
  protected readonly datos = inject(DatosService);
  readonly evento = input.required<Evento>();
  /** Mostrar la fecha además de la hora. */
  readonly conFecha = input(false);
  /** Mostrar la etiqueta verde "Venta" (en Caja no hace falta). */
  readonly etiquetaVenta = input(true);

  protected readonly anulada = computed(() => {
    const e = this.evento();
    return e.tipo === 'venta' && !!e.anulada;
  });
  protected readonly hora = computed(() => horaMinutos(this.evento().t));
  protected readonly fecha = computed(() => diaMes(this.evento().t));

  protected nombreProd(id?: string): string {
    return this.datos.prod(id)?.nombre ?? '—';
  }
  protected readonly medioTxt = medioTxt;
  protected items(e: EventoVenta): string {
    return e.items.map((i) => `${i.cant} × ${i.nombre ?? this.nombreProd(i.pid)}`).join(', ');
  }
  /** Nombre guardado en el movimiento (por si se borró el producto o la mercadería). */
  protected nombre(e: EventoProd | EventoMerma): string {
    return e.nombre || this.datos.prod(e.prod)?.nombre || '—';
  }
  protected insumo(e: EventoCompra | EventoImprevisto): string {
    const i = this.datos.ins(e.ins);
    return `${e.nombre || i?.nombre || '—'} (${cantTxt(e.cant, e.unidad || i?.unidad || 'u')})`;
  }
  /** "20 ×" para productos; "2 kg de" para una preparación propia (masa, salsa…). */
  protected cantProd(e: EventoProd): string {
    if (!e.ins) return `${e.unidades} ×`;
    return `${cantTxt(e.unidades, this.datos.ins(e.ins)?.unidad ?? 'kg')} de`;
  }
  /** "se pusieron a hacer 20 · sobraron 2 planchas" (si la máquina no dio justo). */
  protected extraProd(e: EventoProd): string {
    const partes: string[] = [];
    if (e.esperado != null && Math.abs(e.esperado - e.unidades) > 1e-9) {
      partes.push(`se puso a hacer ${e.ins ? cantTxt(e.esperado, this.datos.ins(e.ins)?.unidad ?? 'kg') : e.esperado}`);
    }
    if (e.remanente) {
      const p = this.datos.prod(e.prod);
      partes.push(`sobró ${sueltoTxt(e.remanente, p?.suelto ?? 'unidad')} suelto`);
    }
    return partes.join(' · ');
  }
  /** Lo que dejó el cliente al momento de una venta con seña. */
  protected dejo(e: EventoVenta): number {
    return pagosDe(e).reduce((a, p) => a + p.monto, 0);
  }
  protected cobrado(e: EventoCobro): number {
    return e.pagos.reduce((a, p) => a + p.monto, 0);
  }
}
