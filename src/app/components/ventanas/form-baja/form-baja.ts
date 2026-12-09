import { Component, ElementRef, inject, input } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { numero, obligatorio, revisar } from '../../../core/utils/validadores';
import { ErrorCampo } from '../../error-campo/error-campo';
import { Producto } from '../../../core/models';
import { num } from '../../../core/utils/formatos';
import { DatosService } from '../../../services/datos.service';
import { UiService } from '../../../services/ui.service';
import { Icono } from '../../icono/icono';

/** Dar de baja productos (vencidos, rotos…): se restan del stock y se anotan como pérdida. */
@Component({
  selector: 'app-form-baja',
  imports: [ReactiveFormsModule, ErrorCampo, Icono],
  templateUrl: './form-baja.html',
})
export class FormBaja {
  private readonly datos = inject(DatosService);
  protected readonly ui = inject(UiService);
  readonly producto = input.required<Producto>();
  protected readonly motivos = ['Se venció', 'Se rompió o se dañó', 'Muestra o regalo', 'Otro motivo'];
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly f = new FormGroup({
    cant: new FormControl('', {
      nonNullable: true,
      validators: [obligatorio('Poné cuántos'), numero({ min: 1, entero: true, maxDe: () => this.producto().stock })],
    }),
    motivo: new FormControl(this.motivos[0], { nonNullable: true }),
  });

  protected guardar(): void {
    if (!revisar(this.f, this.el.nativeElement)) return;
    const p = this.producto();
    const c = num(this.f.value.cant);
    this.ui.intentar(
      () => this.datos.ejecutar('dar_baja', { p_producto: p.id, p_cantidad: c, p_motivo: this.f.value.motivo }),
      `Se dieron de baja ${c} de ${p.nombre}`,
    );
  }
}
