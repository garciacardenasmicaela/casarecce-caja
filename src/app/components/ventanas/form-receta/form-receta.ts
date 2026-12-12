import { Component, ElementRef, computed, inject, input, OnInit } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { AbstractControl, FormArray, FormControl, FormGroup, ReactiveFormsModule, ValidationErrors } from '@angular/forms';
import { CATEGORIAS, Categoria, Receta, Unidad } from '../../../core/models';
import { num } from '../../../core/utils/formatos';
import { numero, obligatorio, revisar } from '../../../core/utils/validadores';
import { DatosService } from '../../../services/datos.service';
import { UiService } from '../../../services/ui.service';
import { ErrorCampo } from '../../error-campo/error-campo';
import { Icono } from '../../icono/icono';
import { Pesos } from '../../../shared/pesos/pesos';

type FilaIngrediente = FormGroup<{ insumo: FormControl<string>; cantidad: FormControl<string> }>;

/** Al menos un ingrediente con cantidad, y sin repetir la misma mercadería. */
function ingredientesValidos(c: AbstractControl): ValidationErrors | null {
  const filas = (c.value as { insumo: string; cantidad: string }[]).filter((f) => num(f.cantidad) > 0);
  if (!filas.length) return { ingredientes: 'Agregá al menos un ingrediente con su cantidad' };
  if (new Set(filas.map((f) => f.insumo)).size !== filas.length)
    return { ingredientes: 'Hay un ingrediente repetido: juntalo en una sola fila' };
  return null;
}

/**
 * Nueva receta o editar una: nombre, cuánto rinde, precio e ingredientes (con el costo en vivo).
 * Puede ser de un producto para vender o de una preparación propia (masa, salsa…) que queda como mercadería.
 */
@Component({
  selector: 'app-form-receta',
  imports: [ReactiveFormsModule, ErrorCampo, Pesos, Icono],
  templateUrl: './form-receta.html',
  styleUrl: './form-receta.scss',
})
export class FormReceta implements OnInit {
  protected readonly datos = inject(DatosService);
  protected readonly ui = inject(UiService);
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly receta = input<Receta | null>(null);
  /** Para una receta nueva: si es un producto o una preparación propia. */
  readonly tipo = input<'producto' | 'preparacion'>('producto');

  protected readonly categorias = Object.entries(CATEGORIAS) as [Categoria, string][];
  protected readonly f = new FormGroup({
    tipo: new FormControl<'producto' | 'preparacion'>('producto', { nonNullable: true }),
    nombre: new FormControl('', { nonNullable: true, validators: [obligatorio('Poné el nombre')] }),
    rinde: new FormControl('', {
      nonNullable: true,
      validators: [obligatorio('Poné cuánto sale de una tanda'), numero({ mayorQue: 0 })],
    }),
    unidad: new FormControl('', { nonNullable: true }),
    /** Unidad de una preparación propia (como la mercadería). */
    unidadPrep: new FormControl<Unidad>('kg', { nonNullable: true }),
    categoria: new FormControl<Categoria>('pastas', { nonNullable: true }),
    precio: new FormControl('', {
      nonNullable: true,
      validators: [numero({ min: 0, entero: true, mensaje: 'Poné el precio en pesos enteros' })],
    }),
    ing: new FormArray<FilaIngrediente>([], { validators: ingredientesValidos }),
    /** Cómo se cuenta lo que sobra suelto de la máquina, y cuánto lleva una caja. */
    suelto: new FormControl<'unidad' | 'plancha'>('unidad', { nonNullable: true }),
    porCaja: new FormControl('', {
      nonNullable: true,
      validators: [numero({ min: 1, entero: true, mensaje: 'Poné un número entero (ej: 18)' })],
    }),
  });

  /** Los valores del formulario como signal, para calcular el costo en vivo. */
  private readonly valor = toSignal(this.f.valueChanges, { initialValue: this.f.getRawValue() });

  ngOnInit(): void {
    const r = this.receta();
    if (r?.ins) {
      const i = this.datos.ins(r.ins);
      this.f.patchValue({ tipo: 'preparacion', nombre: i?.nombre ?? '', rinde: String(r.rinde), unidadPrep: i?.unidad ?? 'kg' });
    } else if (r) {
      const p = this.datos.prod(r.prod);
      this.f.patchValue({
        nombre: p?.nombre ?? '',
        rinde: String(r.rinde),
        precio: p?.precio ? String(p.precio) : '',
        unidad: p?.unidad ?? '',
        suelto: p?.suelto ?? 'unidad',
        porCaja: p?.porCaja ? String(p.porCaja) : '',
      });
    }
    if (!r) this.f.controls.tipo.setValue(this.tipo());
    if (r) for (const [i, q] of r.ing) this.agregarIngrediente(i, String(q));
    else this.agregarIngrediente();
  }

  protected readonly esPrep = computed(() => this.valor().tipo === 'preparacion');
  /** La mercadería que se puede usar (una preparación no se usa a sí misma). */
  protected readonly ingredientes = computed(() => this.datos.insumos().filter((i) => !this.receta()?.ins || i.id !== this.receta()!.ins));
  /** Separadas: lo que es producción propia (masas, rellenos…) y la mercadería comprada. */
  protected readonly propias = computed(() => this.ingredientes().filter((i) => this.datos.recetaDeInsumo(i.id)));
  protected readonly compradas = computed(() => this.ingredientes().filter((i) => !this.datos.recetaDeInsumo(i.id)));

  protected readonly costoTanda = computed(() =>
    (this.valor().ing ?? []).reduce((s, x) => s + (num(x?.cantidad) || 0) * (x?.insumo ? this.datos.costoInsumo(x.insumo) : 0), 0),
  );
  protected readonly costoUnidad = computed(() => {
    const r = num(this.valor().rinde) || 0;
    return r ? this.costoTanda() / r : 0;
  });
  protected readonly ganancia = computed(() => (num(this.valor().precio) || 0) - this.costoUnidad());

  protected agregarIngrediente(
    insumo = (this.esPrep() ? this.compradas() : this.propias())[0]?.id ?? this.ingredientes()[0]?.id ?? '',
    cantidad = '',
  ): void {
    this.f.controls.ing.push(
      new FormGroup({
        insumo: new FormControl(insumo, { nonNullable: true }),
        cantidad: new FormControl(cantidad, { nonNullable: true, validators: [numero({ mayorQue: 0 })] }),
      }),
    );
  }
  protected quitarIngrediente(k: number): void {
    if (this.f.controls.ing.length > 1) this.f.controls.ing.removeAt(k);
  }
  protected unidadDe(id: string): string {
    const u = this.datos.ins(id)?.unidad;
    return u === 'u' ? 'unid.' : (u ?? '');
  }

  protected guardar(): void {
    if (!revisar(this.f, this.el.nativeElement)) return;
    const v = this.f.getRawValue();
    const r = this.receta();
    const prep = v.tipo === 'preparacion';
    if (!prep && !Number.isInteger(num(v.rinde))) {
      this.f.controls.rinde.setErrors({ entero: 'Para un producto, poné cuántas unidades enteras salen' });
      this.f.controls.rinde.markAsTouched();
      return;
    }
    const p = {
      ...(r ? { receta_id: r.id } : {}),
      tipo: v.tipo,
      nombre: v.nombre.trim(),
      precio: prep ? 0 : num(v.precio) || 0,
      categoria: v.categoria,
      rinde: num(v.rinde),
      unidad: prep ? v.unidadPrep : v.unidad.trim() || (r ? this.datos.prod(r.prod)?.unidad : '') || 'unidad',
      ing: v.ing.filter((x) => num(x.cantidad) > 0).map((x) => ({ insumo_id: x.insumo, cantidad: num(x.cantidad) })),
    };
    const aviso =
      !prep && !p.precio ? 'Receta guardada. Ponele precio para venderlo (mientras tanto no aparece en la web)' : 'Receta guardada';
    this.ui.intentar(async () => {
      const id = await this.datos.ejecutar<string>('guardar_receta', { p }, prep);
      if (prep) return;
      // Cómo se arma una caja con lo que sobra de la máquina
      const prod = r?.prod ?? this.datos.receta(id)?.prod;
      if (!prod) await this.datos.cargar();
      const pid = prod ?? this.datos.receta(id)?.prod;
      if (pid)
        await this.datos.ejecutar('config_remanente', {
          p_producto: pid,
          p_por_caja: num(v.porCaja) || null,
          p_suelto: v.suelto,
        });
    }, aviso);
  }
}
