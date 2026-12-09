import { Component, ElementRef, inject, input } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { numero, obligatorio, revisar } from '../../../core/utils/validadores';
import { ErrorCampo } from '../../error-campo/error-campo';
import { Producto } from '../../../core/models';
import { num } from '../../../core/utils/formatos';
import { DatosService } from '../../../services/datos.service';
import { UiService } from '../../../services/ui.service';
import { Icono } from '../../icono/icono';

/** Sumar stock a un producto sin pasar por Producir. */
@Component({
  selector: 'app-form-sumar-producto',
  imports: [ReactiveFormsModule, ErrorCampo, Icono],
  templateUrl: './form-sumar-producto.html',
})
export class FormSumarProducto {
  private readonly datos = inject(DatosService);
  protected readonly ui = inject(UiService);
  readonly producto = input.required<Producto>();
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly f = new FormGroup({
    cant: new FormControl('', {
      nonNullable: true,
      validators: [obligatorio('Poné cuántos sumás'), numero({ min: 1, max: 99999, entero: true })],
    }),
  });

  protected guardar(): void {
    if (!revisar(this.f, this.el.nativeElement)) return;
    const c = num(this.f.value.cant);
    const p = this.producto();
    this.ui.intentar(async () => {
      // ajustar_stock (de la web) suma de forma segura aunque se venda al mismo tiempo
      await this.datos.escribir((sb) => sb.rpc('ajustar_stock', { p_id: p.id, p_delta: c }));
      this.datos.reg('Agregó stock', `${p.nombre} · +${c}`, 'stock');
    }, `Se sumaron ${c} al stock`);
  }
}
