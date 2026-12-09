import { Component, ElementRef, inject, input, OnInit } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { numero as validarNumero, obligatorio, revisar } from '../../../core/utils/validadores';
import { ErrorCampo } from '../../error-campo/error-campo';
import { Insumo, Unidad } from '../../../core/models';
import { cantTxt, num, numero, pesos } from '../../../core/utils/formatos';
import { DatosService } from '../../../services/datos.service';
import { UiService } from '../../../services/ui.service';
import { Icono } from '../../icono/icono';
import { avisarCostos } from '../aviso-costos/aviso-costos';

/** Agregar o editar una mercadería (harina, huevos…). */
@Component({
  selector: 'app-form-insumo',
  imports: [ReactiveFormsModule, ErrorCampo, Icono],
  templateUrl: './form-insumo.html',
})
export class FormInsumo implements OnInit {
  private readonly datos = inject(DatosService);
  protected readonly ui = inject(UiService);
  /** Si viene, se edita; si no, se agrega una nueva. */
  readonly insumo = input<Insumo | null>(null);

  protected readonly unidades: [Unidad, string][] = [
    ['kg', 'kilos (kg)'],
    ['l', 'litros'],
    ['u', 'unidades'],
  ];
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly f = new FormGroup({
    nombre: new FormControl('', { nonNullable: true, validators: [obligatorio('Poné el nombre')] }),
    unidad: new FormControl<Unidad>('kg', { nonNullable: true }),
    stock: new FormControl('', {
      nonNullable: true,
      validators: [obligatorio('Poné cuánto tenés (0 si no hay)'), validarNumero({ min: 0 })],
    }),
    precio: new FormControl('', { nonNullable: true, validators: [obligatorio('Poné el precio'), validarNumero({ min: 0 })] }),
    min: new FormControl('', { nonNullable: true, validators: [validarNumero({ min: 0 })] }),
  });

  ngOnInit(): void {
    const i = this.insumo();
    if (i) this.f.setValue({ nombre: i.nombre, unidad: i.unidad, stock: numero(i.stock), precio: String(i.costo), min: numero(i.min) });
  }

  protected guardar(): void {
    if (!revisar(this.f, this.el.nativeElement)) return;
    const v = this.f.getRawValue();
    const stock = num(v.stock),
      precio = num(v.precio),
      min = num(v.min || 0);
    const i = this.insumo();
    const nombre = v.nombre.trim();
    if (!i) {
      // Nueva: la base calcula el costo por unidad y anota la compra
      this.ui.intentar(
        () =>
          this.datos.ejecutar('crear_insumo', {
            p_nombre: nombre,
            p_unidad: v.unidad,
            p_stock: stock,
            p_precio_total: precio,
            p_minimo: min || 0,
          }),
        'Mercadería guardada',
      );
      return;
    }
    const antesCosto = i.costo;
    const antesStock = i.stock;
    this.ui
      .intentar(async () => {
        await this.datos.escribir((sb) =>
          sb
            .from('insumos')
            .update({ nombre, unidad: v.unidad, stock, costo: precio, minimo: min || 0 })
            .eq('id', i.id),
        );
        if (antesStock !== stock)
          this.datos.reg('Ajuste de stock', `${nombre}: ${cantTxt(antesStock, i.unidad)} → ${cantTxt(stock, v.unidad)}`, 'stock');
        if (antesCosto !== precio) this.datos.reg('Cambio de costo', `${nombre}: ${pesos(antesCosto)} → ${pesos(precio)}`, 'precio');
      }, 'Mercadería guardada')
      .then((ok) => {
        const nuevo = this.datos.ins(i.id);
        if (ok && nuevo) avisarCostos(this.ui, this.datos, nuevo, antesCosto);
      });
  }
}
