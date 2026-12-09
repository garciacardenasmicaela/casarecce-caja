import { Component, ElementRef, inject } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { numero, obligatorio, revisar } from '../../../core/utils/validadores';
import { ErrorCampo } from '../../error-campo/error-campo';

import { num, pesos } from '../../../core/utils/formatos';
import { DatosService } from '../../../services/datos.service';
import { UiService } from '../../../services/ui.service';
import { Icono } from '../../icono/icono';

/** Fondo inicial: con cuánta plata empieza la caja del día (para dar vuelto). */
@Component({
  selector: 'app-form-fondo',
  imports: [ReactiveFormsModule, ErrorCampo, Icono],
  templateUrl: './form-fondo.html',
})
export class FormFondo {
  private readonly datos = inject(DatosService);
  protected readonly ui = inject(UiService);
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly f = new FormGroup({
    monto: new FormControl(String(this.datos.config().fondos[this.datos.hoy()] ?? ''), {
      nonNullable: true,
      validators: [obligatorio('Poné cuánta plata hay'), numero({ min: 0 })],
    }),
  });

  protected guardar(): void {
    if (!revisar(this.f, this.el.nativeElement)) return;
    const m = num(this.f.value.monto);
    this.ui.intentar(async () => {
      await this.datos.escribir((sb) =>
        sb.from('fondos').upsert({ dia: this.datos.hoy(), monto: Math.round(m), actualizado: new Date().toISOString() }),
      );
      this.datos.reg('Fondo inicial', pesos(m));
    }, 'Fondo inicial guardado');
  }
}
