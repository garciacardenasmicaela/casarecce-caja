import { Component, ElementRef, inject, input, OnInit } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { numero, obligatorio, revisar } from '../../../core/utils/validadores';
import { ErrorCampo } from '../../error-campo/error-campo';
import { CATEGORIAS, Categoria, Producto } from '../../../core/models';
import { num, pesos } from '../../../core/utils/formatos';
import { DatosService } from '../../../services/datos.service';
import { UiService } from '../../../services/ui.service';
import { Icono } from '../../icono/icono';

/**
 * Agregar o editar un producto para vender. Es el MISMO producto que muestra la web
 * (precio y stock compartidos). La foto se carga desde el panel de la web.
 */
@Component({
  selector: 'app-form-producto',
  imports: [ReactiveFormsModule, ErrorCampo, Icono],
  templateUrl: './form-producto.html',
})
export class FormProducto implements OnInit {
  private readonly datos = inject(DatosService);
  protected readonly ui = inject(UiService);
  readonly producto = input<Producto | null>(null);

  protected readonly categorias = Object.entries(CATEGORIAS) as [Categoria, string][];
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly f = new FormGroup({
    nombre: new FormControl('', { nonNullable: true, validators: [obligatorio('Poné el nombre')] }),
    categoria: new FormControl<Categoria>('pastas', { nonNullable: true }),
    unidad: new FormControl('', { nonNullable: true }),
    precio: new FormControl('', {
      nonNullable: true,
      validators: [numero({ min: 0, entero: true, mensaje: 'Poné el precio en pesos enteros' })],
    }),
    enWeb: new FormControl(true, { nonNullable: true }),
    stock: new FormControl('', {
      nonNullable: true,
      validators: [obligatorio('Poné cuántos hay (0 si no hay)'), numero({ min: 0, entero: true })],
    }),
    diasVence: new FormControl('', {
      nonNullable: true,
      validators: [numero({ min: 1, max: 3650, entero: true, mensaje: 'Poné cuántos días (ej: 5)' })],
    }),
  });

  ngOnInit(): void {
    const p = this.producto();
    if (p)
      this.f.setValue({
        nombre: p.nombre,
        categoria: p.categoria,
        unidad: p.unidad,
        precio: String(p.precio),
        stock: String(p.stock),
        diasVence: p.diasVence ? String(p.diasVence) : '',
        // Un producto que no tenía precio se publica al ponérselo (se puede destildar)
        enWeb: p.enWeb || !p.precio,
      });
  }

  protected guardar(): void {
    if (!revisar(this.f, this.el.nativeElement)) return;
    const v = this.f.getRawValue();
    const precio = num(v.precio) || 0,
      stock = num(v.stock);
    const fila = {
      nombre: v.nombre.trim(),
      categoria: v.categoria,
      unidad: v.unidad.trim() || 'unidad',
      precio,
      stock,
      dias_vencimiento: v.diasVence.trim() ? num(v.diasVence) : null,
      // Sin precio no se puede mostrar en la web
      en_web: precio > 0 && v.enWeb,
    };
    const p = this.producto();
    this.ui.intentar(
      async () => {
        if (p) {
          await this.datos.escribir((sb) => sb.from('productos').update(fila).eq('id', p.id));
          if (p.precio !== precio) this.datos.reg('Cambio de precio', `${fila.nombre}: ${pesos(p.precio)} → ${pesos(precio)}`, 'precio');
          if (p.stock !== stock) this.datos.reg('Ajuste de stock', `${fila.nombre}: ${p.stock} → ${stock}`, 'stock');
        } else {
          await this.datos.escribir((sb) => sb.from('productos').insert(fila));
          this.datos.reg('Nuevo producto', fila.nombre, 'stock');
        }
      },
      precio > 0 ? 'Producto guardado' : 'Guardado. Sin precio no se vende ni aparece en la web',
    );
  }
}
