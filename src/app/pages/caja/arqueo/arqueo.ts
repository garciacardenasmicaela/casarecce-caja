import { Tramo, VerMas } from '../../../shared/ver-mas/ver-mas';
import { Component, computed, inject, signal } from '@angular/core';
import { Icono } from '../../../components/icono/icono';
import { DENOMINACIONES, Retiro } from '../../../core/models';
import { FormRetiro } from '../../../components/ventanas/form-retiro/form-retiro';
import { SesionService } from '../../../services/sesion.service';
import { horaMinutos } from '../../../core/utils/fechas';
import { esc, num, pesos } from '../../../core/utils/formatos';
import { DatosService } from '../../../services/datos.service';
import { UiService } from '../../../services/ui.service';
import { ChipFondo } from '../chip-fondo/chip-fondo';
import { Pesos } from '../../../shared/pesos/pesos';

/** Pestaña "Arqueo": contar el efectivo del cajón y compararlo con lo que debería haber. */
@Component({
  selector: 'app-arqueo',
  imports: [Pesos, Icono, ChipFondo, VerMas],
  templateUrl: './arqueo.html',
  styleUrl: './arqueo.scss',
})
export class Arqueo {
  protected readonly tramoRet = new Tramo(5);
  private readonly datos = inject(DatosService);
  private readonly ui = inject(UiService);
  private readonly sesion = inject(SesionService);

  protected readonly den = DENOMINACIONES;
  protected readonly cant = signal<Record<number, number>>({});
  protected readonly otros = signal(0);
  protected readonly hora = horaMinutos;

  protected readonly fondo = computed(() => {
    return this.datos.config().fondos[this.datos.hoy()] ?? 0;
  });
  protected readonly efectivoHoy = computed(() => {
    return this.datos.efectivoHoy();
  });
  protected readonly retiros = this.datos.retirosHoy;
  protected readonly retirado = this.datos.retiradoHoy;
  protected readonly esperado = this.datos.efectivoEnCajon;
  protected readonly contado = computed(() => this.den.reduce((a, d) => a + d * (this.cant()[d] || 0), 0) + this.otros());
  protected readonly dif = computed(() => this.contado() - this.esperado());
  protected readonly estado = computed<[string, string, string]>(() => {
    const d = this.dif();
    return d === 0
      ? ['ok', 'Coincide: no sobra ni falta', '']
      : d > 0
        ? ['sobra', 'Sobra plata', pesos(d)]
        : ['falta', 'Falta plata', pesos(-d)];
  });
  protected readonly guardado = computed(() => {
    return this.datos.config().arqueos[this.datos.hoy()] ?? null;
  });

  protected billete(d: number, texto: string): void {
    const n = Math.floor(num(texto));
    this.cant.update((c) => ({ ...c, [d]: Number.isNaN(n) ? 0 : Math.max(0, n) }));
  }
  protected escribirOtros(texto: string): void {
    const n = num(texto);
    this.otros.set(Number.isNaN(n) ? 0 : Math.max(0, Math.round(n)));
  }

  /** Sacar plata del cajón: lo autoriza el dueño. */
  protected retirar(): void {
    this.sesion.requerirDueno('Retirar efectivo', (clave) => this.ui.abrir(FormRetiro, { claveDueno: clave }));
  }

  protected anularRetiro(r: Retiro): void {
    this.sesion.requerirDueno('Anular un retiro', (clave) =>
      this.ui.confirmar({
        titulo: 'Anular el retiro',
        html: `Se anula el retiro de <b>${pesos(r.monto)}</b>${r.motivo ? ' (' + esc(r.motivo) + ')' : ''}. Esa plata vuelve a contar en el cajón.`,
        si: 'Sí, anular',
        peligro: true,
        accion: () => this.ui.intentar(() => this.datos.ejecutar('anular_retiro', { p_id: r.id, p_pin_dueno: clave }), 'Retiro anulado'),
      }),
    );
  }

  protected guardar(): void {
    const contado = this.contado(),
      esperado = this.esperado();
    this.ui.intentar(
      async () => {
        await this.datos.escribir((sb) =>
          sb.from('arqueos').upsert({
            dia: this.datos.hoy(),
            contado,
            esperado,
            fondo: this.fondo(),
            creado: new Date().toISOString(),
            rol: this.datos.usuario(),
          }),
        );
        this.datos.reg(
          'Arqueo de caja',
          `contado ${pesos(contado)} · esperado ${pesos(esperado)} · diferencia ${pesos(contado - esperado)}`,
          'venta',
        );
      },
      'Arqueo guardado',
      false,
    );
  }
}
