import { Component, ElementRef, inject } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { numero, obligatorio, revisar } from '../../../core/utils/validadores';
import { ErrorCampo } from '../../error-campo/error-campo';
import { cantTxt, num } from '../../../core/utils/formatos';
import { DatosService } from '../../../services/datos.service';
import { UiService } from '../../../services/ui.service';
import { Icono } from '../../icono/icono';

/** Imprevisto: mercadería que se cayó, se venció o se usó de más. Se resta del stock. */
@Component({
  selector: 'app-form-imprevisto',
  imports: [ReactiveFormsModule, ErrorCampo, Icono],
  templateUrl: './form-imprevisto.html',
})
export class FormImprevisto {
  protected readonly datos = inject(DatosService);
  protected readonly ui = inject(UiService);
  protected readonly cantTxt = cantTxt;
  protected readonly motivos = ['Se cayó o se rompió', 'Se venció o se echó a perder', 'Se usó de más en la receta', 'Otro motivo'];
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly f = new FormGroup({
    ins: new FormControl(this.datos.insumos()[0]?.id ?? '', { nonNullable: true, validators: [obligatorio('Elegí la mercadería')] }),
    cant: new FormControl('', { nonNullable: true, validators: [obligatorio('Poné cuánto se perdió'), numero({ mayorQue: 0 })] }),
    motivo: new FormControl(this.motivos[0], { nonNullable: true }),
  });

  protected guardar(): void {
    if (!revisar(this.f, this.el.nativeElement)) return;
    const i = this.datos.ins(this.f.value.ins);
    const c = num(this.f.value.cant);
    if (!i) return;
    const real = Math.min(c, i.stock);
    this.ui.intentar(
      () => this.datos.ejecutar('registrar_imprevisto', { p_insumo: i.id, p_cantidad: c, p_motivo: this.f.value.motivo }),
      `Se restaron ${cantTxt(real, i.unidad)} de ${i.nombre}`,
    );
  }
}
