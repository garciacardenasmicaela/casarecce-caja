import { Component, ElementRef, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { obligatorio, revisar } from '../../core/utils/validadores';
import { ErrorCampo } from '../../components/error-campo/error-campo';
import { Icono } from '../../components/icono/icono';
import { CuentaService } from '../../services/cuenta.service';

/**
 * Se ve una sola vez por computadora: conectarla con la cuenta del local en Supabase.
 * Después ya queda conectada y se entra con la clave de 4 números.
 */
@Component({
  selector: 'app-conectar',
  imports: [ReactiveFormsModule, ErrorCampo, Icono],
  templateUrl: './conectar.html',
  // Usa el mismo diseño que la pantalla de entrada.
})
export class Conectar {
  private readonly cuenta = inject(CuentaService);
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly f = new FormGroup({
    email: new FormControl('', { nonNullable: true, validators: [obligatorio('Poné el email'), Validators.email] }),
    clave: new FormControl('', { nonNullable: true, validators: [obligatorio('Poné la contraseña')] }),
  });
  protected readonly error = signal('');
  protected readonly enviando = signal(false);

  protected async conectar(): Promise<void> {
    this.error.set('');
    if (!revisar(this.f, this.el.nativeElement)) return;
    const { email, clave } = this.f.getRawValue();
    this.enviando.set(true);
    this.error.set((await this.cuenta.conectar(email, clave)) ?? '');
    this.enviando.set(false);
  }
}
