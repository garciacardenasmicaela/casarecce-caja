import { AbstractControl, FormGroup, ValidationErrors, ValidatorFn } from '@angular/forms';
import { num } from './formatos';

/**
 * Validadores para los formularios (Reactive Forms). Los números se escriben como en Argentina
 * ("22.000", "1,5") y se leen con num(). Cada error trae el mensaje para mostrar abajo del campo.
 */

/** Obligatorio (no vale solo espacios). */
export const obligatorio =
  (mensaje = 'Completá este dato'): ValidatorFn =>
  (c: AbstractControl): ValidationErrors | null =>
    String(c.value ?? '').trim() ? null : { obligatorio: mensaje };

/** Un número con límites. Vacío pasa (para eso está `obligatorio`). */
export function numero(
  op: { min?: number; max?: number; mayorQue?: number; entero?: boolean; maxDe?: () => number; mensaje?: string } = {},
): ValidatorFn {
  return (c: AbstractControl): ValidationErrors | null => {
    const texto = String(c.value ?? '').trim();
    if (!texto) return null;
    const n = num(texto);
    const max = op.maxDe ? op.maxDe() : op.max;
    if (Number.isNaN(n)) return { numero: 'Escribí solo números (ej: 1.500 o 2,5)' };
    if (op.entero && !Number.isInteger(n)) return { numero: op.mensaje ?? 'Poné un número entero, sin coma' };
    if (op.mayorQue != null && !(n > op.mayorQue)) return { numero: op.mensaje ?? `Tiene que ser mayor que ${op.mayorQue}` };
    if (op.min != null && n < op.min) return { numero: op.mensaje ?? `Tiene que ser ${op.min} o más` };
    if (max != null && n > max) return { numero: op.mensaje ?? `Tiene que ser ${max} o menos` };
    return null;
  };
}

/** El primer mensaje de error de un campo. */
export const mensajeDe = (c: AbstractControl | null): string | null => {
  const e = c?.errors;
  if (!e) return null;
  if (e['email']) return 'Revisá el email (ej: nombre@gmail.com)';
  const v = Object.values(e)[0];
  return typeof v === 'string' ? v : 'Revisá este dato';
};

/**
 * Antes de guardar: si hay errores los muestra todos y pone el cursor en el primero.
 * Devuelve true si el formulario está bien.
 */
export function revisar(form: FormGroup, raiz?: HTMLElement | null): boolean {
  if (form.valid) return true;
  form.markAllAsTouched();
  setTimeout(() => (raiz?.querySelector('.ng-invalid:not(form)') as HTMLElement | null)?.focus());
  return false;
}
