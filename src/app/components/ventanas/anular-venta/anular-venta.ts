import { Component, computed, inject, input } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { horaMinutos } from '../../../core/utils/fechas';
import { DatosService } from '../../../services/datos.service';
import { HistorialService } from '../../../services/historial.service';
import { UiService } from '../../../services/ui.service';
import { Pesos } from '../../../shared/pesos/pesos';

/** Ventana para anular una venta: elegir el motivo y confirmar. */
@Component({
  selector: 'app-anular-venta',
  imports: [ReactiveFormsModule, Pesos],
  templateUrl: './anular-venta.html',
})
export class AnularVenta {
  private readonly datos = inject(DatosService);
  private readonly historial = inject(HistorialService);
  protected readonly ui = inject(UiService);
  readonly id = input.required<string>();
  /** Clave del dueño si la autorizó (cuando está el cajero). La verifica la base. */
  readonly claveDueno = input<string | null>(null);

  protected readonly e = computed(() => (this.datos.venta(this.id()) ?? this.historial.venta(this.id()))!);
  protected readonly hora = computed(() => horaMinutos(this.e().t));
  protected readonly detalle = computed(() =>
    this.e()
      .items.map((i) => `${i.cant} × ${i.nombre ?? this.datos.prod(i.pid)?.nombre ?? '—'}`)
      .join(', '),
  );
  protected readonly motivos = ['Error al cargar', 'El cliente se arrepintió', 'Producto en mal estado', 'Otro motivo'];
  protected readonly motivo = new FormControl(this.motivos[0], { nonNullable: true });

  protected anular(): void {
    this.ui.intentar(
      () => this.datos.ejecutar('anular_venta', { p_venta: this.id(), p_motivo: this.motivo.value, p_pin_dueno: this.claveDueno() }),
      'Venta anulada: los productos volvieron al stock',
    );
  }
  protected cerrar(): void {
    this.ui.cerrar();
  }
}
