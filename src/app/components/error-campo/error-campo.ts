import { Component, input } from '@angular/core';
import { AbstractControl } from '@angular/forms';
import { mensajeDe } from '../../core/utils/validadores';

/**
 * El mensaje de error de un campo, justo debajo de él. Aparece cuando la persona ya tocó el
 * campo (o intentó guardar) y el dato no está bien. Los lectores de pantalla lo anuncian.
 *
 * Uso: <input formControlName="cant" aria-describedby="err-cant" /> <app-error-campo id="err-cant" [control]="f.controls.cant" />
 */
@Component({
  selector: 'app-error-campo',
  template: `@if (control().invalid && (control().touched || control().dirty)) {
    <small class="error-campo" role="alert">{{ mensaje() }}</small>
  }`,
  styles: `
    .error-campo {
      color: var(--rojo);
      font-weight: 600;
      font-size: 0.9rem;
    }
  `,
})
export class ErrorCampo {
  readonly control = input.required<AbstractControl>();
  protected mensaje(): string | null {
    return mensajeDe(this.control());
  }
}
