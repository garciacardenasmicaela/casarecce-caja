import { Component, computed, inject, input } from '@angular/core';
import { MEDIOS, Medio } from '../../../core/models';
import { pesos } from '../../../core/utils/formatos';
import { conRecargo } from '../../../core/utils/dinero';
import { DatosService } from '../../../services/datos.service';
import { HistorialService } from '../../../services/historial.service';
import { UiService } from '../../../services/ui.service';
import { Icono } from '../../icono/icono';
import { Pesos } from '../../../shared/pesos/pesos';

/** Cobrar lo que falta de una venta con seña. */
@Component({
  selector: 'app-cobrar-saldo',
  imports: [Pesos, Icono],
  templateUrl: './cobrar-saldo.html',
})
export class CobrarSaldo {
  private readonly datos = inject(DatosService);
  private readonly historial = inject(HistorialService);
  protected readonly ui = inject(UiService);
  readonly id = input.required<string>();

  protected readonly e = computed(() => (this.datos.venta(this.id()) ?? this.historial.venta(this.id()))!);
  protected readonly medios = MEDIOS;
  protected monto(m: Medio): number {
    return conRecargo(this.e().saldo ?? 0, m.recargoPct);
  }

  protected elegir(m: Medio): void {
    const e = this.e();
    const monto = this.monto(m);
    this.ui.confirmar({
      titulo: 'Cobrar el saldo',
      html: `Vas a cobrar <b>${pesos(monto)}</b> con <b>${m.nombre}</b> a ${e.cliente}.`,
      si: `Sí, cobrar ${pesos(monto)}`,
      accion: () =>
        this.ui.intentar(() => this.datos.ejecutar('cobrar_saldo', { p_venta: e.id, p_medio: m.id }), `Saldo cobrado: ${pesos(monto)}`),
    });
  }
}
