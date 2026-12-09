import { Component, ElementRef, computed, inject, input, viewChild } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { pagosDe } from '../../../core/calculos';
import { medio } from '../../../core/models';
import { imprimirElemento, pesos, telAR } from '../../../core/utils/formatos';
import { porcentaje } from '../../../core/utils/dinero';
import { dosCifras, horaMinutos } from '../../../core/utils/fechas';
import { DatosService } from '../../../services/datos.service';
import { HistorialService } from '../../../services/historial.service';
import { UiService } from '../../../services/ui.service';
import { Icono } from '../../icono/icono';
import { Pesos } from '../../../shared/pesos/pesos';

/** Ticket de una venta: se puede imprimir o mandar por WhatsApp. */
@Component({
  selector: 'app-ver-ticket',
  imports: [ReactiveFormsModule, Pesos, Icono],
  templateUrl: './ver-ticket.html',
})
export class VerTicket {
  private readonly datos = inject(DatosService);
  private readonly historial = inject(HistorialService);
  protected readonly ui = inject(UiService);
  readonly id = input.required<string>();
  private readonly papel = viewChild<ElementRef<HTMLElement>>('papel');

  protected readonly e = computed(() => (this.datos.venta(this.id()) ?? this.historial.venta(this.id()))!);
  protected readonly pagos = computed(() => pagosDe(this.e()));
  protected readonly recargo = computed(() => this.pagos().reduce((a, p) => a + p.monto - p.base, 0));
  protected readonly descuento = computed(() => porcentaje(this.e().sub, this.e().desc));
  protected readonly fecha = computed(() => {
    const d = new Date(this.e().t);
    return `${dosCifras(d.getDate())}/${dosCifras(d.getMonth() + 1)}/${d.getFullYear()} ${horaMinutos(d)}`;
  });
  protected readonly numero = computed(() => String(this.e().id).slice(-4).toUpperCase());
  protected readonly tel = new FormControl('', { nonNullable: true });
  protected readonly nombreMedio = (id: Parameters<typeof medio>[0]) => medio(id).nombre;
  protected nombreProd(pid: string): string {
    return this.datos.prod(pid)?.nombre ?? '—';
  }

  protected imprimir(): void {
    imprimirElemento(this.papel()?.nativeElement ?? null);
  }

  protected whatsapp(): void {
    const e = this.e();
    const texto = [
      '*CASARECCE · Dulces & Pastas*',
      this.fecha(),
      '',
      ...e.items.map((i) => `${i.cant} x ${i.nombre ?? this.nombreProd(i.pid)}: ${pesos(i.precio * i.cant)}`),
      '',
      e.desc ? `Descuento ${e.desc}%` : null,
      `*TOTAL: ${pesos(e.total)}*`,
      `Pago: ${this.pagos()
        .map((p) => `${medio(p.medio).nombre} ${pesos(p.monto)}`)
        .join(' + ')}`,
      e.saldo ? `Saldo a cobrar: ${pesos(e.saldo)}` : null,
      '',
      '¡Gracias por tu compra!',
    ]
      .filter((x) => x !== null)
      .join('\n');
    window.open(`https://wa.me/${telAR(this.tel.value)}?text=${encodeURIComponent(texto)}`, '_blank', 'noopener');
  }
}
