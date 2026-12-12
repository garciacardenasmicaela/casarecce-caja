import { Component, ElementRef, computed, inject, input } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { Producto } from '../../../core/models';
import { num } from '../../../core/utils/formatos';
import { sueltoTxt } from '../../../core/remanentes';
import { numero, obligatorio, revisar } from '../../../core/utils/validadores';
import { DatosService } from '../../../services/datos.service';
import { UiService } from '../../../services/ui.service';
import { ErrorCampo } from '../../error-campo/error-campo';
import { Icono } from '../../icono/icono';

/** Sacar remanente: se vendió suelto, se tiró o hay que corregir lo anotado. */
@Component({
  selector: 'app-form-remanente',
  imports: [ReactiveFormsModule, ErrorCampo, Icono],
  template: `
    <h2>Sacar remanente</h2>
    <p class="muted" style="margin-bottom: 0.8rem">
      <b>{{ producto().nombre }}</b>: hay {{ hay() }}. Anotá cuánto sacás y por qué.
    </p>
    <form [formGroup]="f" (ngSubmit)="guardar()" novalidate>
      <label class="campo"
        >¿Cuántas {{ nombreSuelto() }}?
        <input class="in num" data-foco formControlName="cantidad" inputmode="decimal" placeholder="Ej: 1" aria-describedby="err-rem" />
        <app-error-campo id="err-rem" [control]="f.controls.cantidad" />
      </label>
      <label class="campo" style="margin-top: 0.8rem"
        >¿Por qué?
        <input class="in" formControlName="motivo" maxlength="120" placeholder="Ej: Se vendió suelto" />
      </label>
      <div class="chips" style="margin-top: 0.5rem">
        @for (m of motivos; track m) {
          <button type="button" class="chip" [attr.aria-pressed]="f.controls.motivo.value === m" (click)="f.controls.motivo.setValue(m)">
            {{ m }}
          </button>
        }
      </div>
      <div class="pie">
        <button type="button" class="btn btn-suave" (click)="ui.cerrar()">Cancelar</button>
        <button class="btn btn-red" type="submit" [disabled]="ui.ocupado()"><app-icono nombre="check" />Sacar</button>
      </div>
    </form>
  `,
})
export class FormRemanente {
  protected readonly datos = inject(DatosService);
  protected readonly ui = inject(UiService);
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly producto = input.required<Producto>();

  protected readonly motivos = ['Se vendió suelto', 'Se tiró', 'Corrección'];
  protected readonly nombreSuelto = computed(() => (this.producto().suelto === 'plancha' ? 'planchas' : 'unidades'));
  protected readonly hay = computed(() => sueltoTxt(this.producto().remanente, this.producto().suelto));
  protected readonly f = new FormGroup({
    cantidad: new FormControl('', { nonNullable: true, validators: [obligatorio('Poné cuánto sacás'), numero({ mayorQue: 0 })] }),
    motivo: new FormControl('Se vendió suelto', { nonNullable: true, validators: [obligatorio('Poné por qué')] }),
  });

  protected guardar(): void {
    if (!revisar(this.f, this.el.nativeElement)) return;
    const c = num(this.f.controls.cantidad.value);
    if (c > this.producto().remanente + 1e-9) {
      this.f.controls.cantidad.setErrors({ max: `Solo hay ${this.hay()}` });
      this.f.controls.cantidad.markAsTouched();
      return;
    }
    this.ui.intentar(
      () =>
        this.datos.ejecutar('descartar_remanente', {
          p_producto: this.producto().id,
          p_cantidad: c,
          p_motivo: this.f.controls.motivo.value.trim(),
        }),
      'Remanente actualizado',
    );
  }
}
