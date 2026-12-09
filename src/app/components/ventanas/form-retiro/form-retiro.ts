import { Component, ElementRef, inject, input } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { num, pesos } from '../../../core/utils/formatos';
import { numero, obligatorio, revisar } from '../../../core/utils/validadores';
import { DatosService } from '../../../services/datos.service';
import { UiService } from '../../../services/ui.service';
import { ErrorCampo } from '../../error-campo/error-campo';
import { Icono } from '../../icono/icono';

/** Retirar efectivo del cajón (por ejemplo, al terminar el turno de la mañana). */
@Component({
  selector: 'app-form-retiro',
  imports: [ReactiveFormsModule, ErrorCampo, Icono],
  templateUrl: './form-retiro.html',
})
export class FormRetiro {
  protected readonly datos = inject(DatosService);
  protected readonly ui = inject(UiService);
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef);
  /** Clave del dueño ya verificada (si lo pidió el cajero). */
  readonly claveDueno = input<string | null>(null);

  protected readonly motivos = ['Fin del turno mañana', 'Fin del turno tarde', 'Pago a proveedor', 'Depósito en el banco'];
  protected readonly f = new FormGroup({
    monto: new FormControl('', {
      nonNullable: true,
      validators: [
        obligatorio('Poné cuánta plata sacás'),
        numero({ mayorQue: 0, entero: true, mensaje: 'Poné pesos enteros (ej: 50.000)' }),
      ],
    }),
    motivo: new FormControl('', { nonNullable: true }),
  });

  protected guardar(): void {
    if (!revisar(this.f, this.el.nativeElement)) return;
    const { monto, motivo } = this.f.getRawValue();
    const m = num(monto);
    this.ui.intentar(
      () => this.datos.ejecutar('registrar_retiro', { p_monto: m, p_motivo: motivo.trim(), p_pin_dueno: this.claveDueno() }),
      `Retiro de ${pesos(m)} anotado. El arqueo ya lo descuenta`,
    );
  }
}
