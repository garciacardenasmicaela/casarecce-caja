import { Component, ElementRef, inject, input } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { numero, obligatorio, revisar } from '../../../core/utils/validadores';
import { ErrorCampo } from '../../error-campo/error-campo';
import { Insumo } from '../../../core/models';
import { cantTxt, num } from '../../../core/utils/formatos';
import { DatosService } from '../../../services/datos.service';
import { UiService } from '../../../services/ui.service';
import { Icono } from '../../icono/icono';
import { avisarCostos } from '../aviso-costos/aviso-costos';

/** Cargar una compra de mercadería: se suma al stock y se recalcula el costo. */
@Component({
  selector: 'app-form-compra',
  imports: [ReactiveFormsModule, ErrorCampo, Icono],
  templateUrl: './form-compra.html',
})
export class FormCompra {
  private readonly datos = inject(DatosService);
  protected readonly ui = inject(UiService);
  readonly insumo = input.required<Insumo>();
  protected readonly cantTxt = cantTxt;
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly f = new FormGroup({
    cant: new FormControl('', { nonNullable: true, validators: [obligatorio('Poné cuánto compraste'), numero({ mayorQue: 0 })] }),
    monto: new FormControl('', { nonNullable: true, validators: [obligatorio('Poné cuánto pagaste'), numero({ min: 0 })] }),
  });

  protected guardar(): void {
    if (!revisar(this.f, this.el.nativeElement)) return;
    const cant = num(this.f.value.cant),
      monto = num(this.f.value.monto);
    const i = this.insumo();
    // La base suma al stock y recalcula el costo (promedio entre lo que había y lo que entró)
    let antesCosto = 0;
    this.ui
      .intentar(
        async () => {
          const r = await this.datos.ejecutar<{ costo_antes: number }>('registrar_compra', {
            p_insumo: i.id,
            p_cantidad: cant,
            p_monto: monto,
          });
          antesCosto = Number(r.costo_antes);
        },
        `Se sumaron ${cantTxt(cant, i.unidad)} de ${i.nombre}`,
      )
      .then((ok) => {
        const nuevo = this.datos.ins(i.id);
        if (ok && nuevo) avisarCostos(this.ui, this.datos, nuevo, antesCosto);
      });
  }
}
