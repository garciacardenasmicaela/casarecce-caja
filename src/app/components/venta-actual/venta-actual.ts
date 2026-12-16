import { Component, computed, inject } from '@angular/core';
import { BILLETES, MEDIOS, MedioId, medio } from '../../core/models';
import { num, pesos } from '../../core/utils/formatos';
import { diaMes, horaMinutos } from '../../core/utils/fechas';
import { CajaService } from '../../services/caja.service';
import { DatosService, mensajeError } from '../../services/datos.service';
import { SesionService } from '../../services/sesion.service';
import { UiService } from '../../services/ui.service';
import { EstadoVacio } from '../estado-vacio/estado-vacio';
import { Icono } from '../icono/icono';
import { TituloPaso } from '../titulo-paso/titulo-paso';
import { FormDescuento } from '../ventanas/form-descuento/form-descuento';
import { VerTicket } from '../ventanas/ver-ticket/ver-ticket';
import { Pesos } from '../../shared/pesos/pesos';

/** Columna derecha de la Caja: lo que lleva el cliente (paso 2) y cómo paga (paso 3). */
@Component({
  selector: '[app-venta-actual]',
  imports: [Pesos, Icono, TituloPaso, EstadoVacio],
  templateUrl: './venta-actual.html',
  styleUrl: './venta-actual.scss',
})
export class VentaActual {
  protected readonly caja = inject(CajaService);
  protected readonly datos = inject(DatosService);
  private readonly sesion = inject(SesionService);
  private readonly ui = inject(UiService);

  protected readonly medios = MEDIOS;
  protected readonly billetes = BILLETES;
  protected readonly v = this.caja.venta;
  protected readonly c = this.caja.calc;
  protected readonly lineas = computed(() => {
    return this.v()
      .lineas.map((l) => ({ ...l, p: this.datos.prod(l.pid)! }))
      .filter((l) => l.p);
  });
  protected readonly m1 = computed(() => medio(this.v().medio));
  protected readonly otrosMedios = computed(() => MEDIOS.filter((m) => m.id !== this.v().medio));
  protected readonly pago2 = computed(() => this.c().pagos.find((p) => p.medio === this.v().medio2));
  protected readonly nombreMedio = (id: MedioId) => medio(id).nombre;
  protected readonly pesosTxt = pesos;
  protected readonly pedidoElegido = computed(() => this.datos.pedidosWeb().find((x) => x.id === this.v().pedidoId));
  protected fechaPedido(t: number): string {
    return `${diaMes(t)} ${horaMinutos(t)}`;
  }
  protected readonly recargoMedio = (id: MedioId) => medio(id).recargoPct;
  protected readonly masAbierto = computed(() => this.v().mixto || this.v().sena || !!this.v().desc || this.v().descAbierto);

  protected numero(texto: string): number | null {
    const n = num(texto);
    return Number.isNaN(n) || texto === '' ? null : n;
  }

  protected agregar(pid: string): void {
    const p = this.datos.prod(pid);
    const error = p && this.caja.agregar(p);
    if (error) this.ui.avisar(error);
  }

  protected empezarDeNuevo(): void {
    this.ui.confirmar({
      titulo: 'Vaciar la venta',
      html: 'Se borran todos los productos de esta venta.',
      si: 'Sí, vaciar',
      peligro: true,
      accion: () => this.caja.vaciar(),
    });
  }

  protected abrirDescuento(): void {
    this.sesion.requerirDueno('Aplicar un descuento personal', (clave) => this.caja.cambiar({ descAbierto: true, pinDueno: clave }));
  }
  protected descuentoOtro(): void {
    this.ui.abrir(FormDescuento);
  }

  /**
   * Cobra sin preguntar "¿Seguro?": después aparece un botón grande "Deshacer" unos segundos.
   * Es más rápido y menos estresante que confirmar cada venta.
   */
  protected async cobrar(): Promise<void> {
    const v = this.v();
    const c = this.c();
    if (!this.caja.puedeCobrar()) return;
    const vuelto = c.efectivo > 0 && v.paga != null && v.paga > c.efectivo ? v.paga - c.efectivo : 0;
    try {
      const r = await this.caja.cobrar();
      const ticket = { texto: 'Ver ticket', accion: () => this.ui.abrir(VerTicket, { id: r.id }) };
      const deshacer = { texto: 'Deshacer', principal: true, accion: () => this.deshacer(r.id) };
      const texto =
        (r.sinInternet
          ? `Sin internet: la venta de ${pesos(r.ahora)} quedó guardada en esta computadora y se manda sola cuando vuelva la conexión.`
          : `${r.saldo > 0 ? 'Seña registrada' : 'Venta cobrada'}: ${pesos(r.ahora)} a las ${horaMinutos(new Date(r.creada))}.`) +
        (vuelto ? ` Vuelto: ${pesos(vuelto)}` : '');
      this.ui.avisar(texto, { botones: [deshacer, ticket], grande: true, segundos: 12 });
    } catch (e) {
      this.ui.avisar(mensajeError(e), { error: true });
    }
  }

  private async deshacer(id: string): Promise<void> {
    try {
      await this.caja.deshacer(id);
      this.ui.avisar('Venta deshecha: los productos volvieron al stock y la venta quedó armada para corregirla');
    } catch (e) {
      this.ui.avisar(mensajeError(e), { error: true });
    }
  }
}
