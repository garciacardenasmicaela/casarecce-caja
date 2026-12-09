import { Component, ElementRef, inject } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { numero, obligatorio, revisar } from '../../../core/utils/validadores';
import { ErrorCampo } from '../../error-campo/error-campo';

import { num } from '../../../core/utils/formatos';
import { CajaService } from '../../../services/caja.service';
import { UiService } from '../../../services/ui.service';
import { Icono } from '../../icono/icono';

/** Descuento personal con un porcentaje a elección. */
@Component({
  selector: 'app-form-descuento',
  imports: [ReactiveFormsModule, ErrorCampo, Icono],
  templateUrl: './form-descuento.html',
})
export class FormDescuento {
  private readonly caja = inject(CajaService);
  protected readonly ui = inject(UiService);
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly f = new FormGroup({
    pct: new FormControl('', {
      nonNullable: true,
      validators: [
        obligatorio('Poné el porcentaje'),
        numero({ min: 1, max: 100, entero: true, mensaje: 'Poné un número entero entre 1 y 100 (ej: 15)' }),
      ],
    }),
  });

  protected aplicar(): void {
    if (!revisar(this.f, this.el.nativeElement)) return;
    const p = num(this.f.value.pct);
    this.caja.cambiar({ desc: p });
    this.ui.cerrar();
  }
}
