import { Component, HostListener, input, signal } from '@angular/core';

/**
 * Teclado de 4 números para poner la clave. También se puede escribir con el teclado.
 * La clave la verifica la base de datos con la función `verificar`
 * (devuelve un mensaje de error, o null si estaba bien).
 */
@Component({
  selector: 'app-pad-pin',
  templateUrl: './pad-pin.html',
  styleUrl: './pad-pin.scss',
  host: { class: 'pad-zona' },
})
export class PadPin {
  readonly verificar = input.required<(clave: string) => Promise<string | null>>();

  protected readonly buf = signal('');
  protected readonly error = signal('');
  protected readonly revisando = signal(false);
  protected readonly numeros = [1, 2, 3, 4, 5, 6, 7, 8, 9];

  protected async tocar(d: string): Promise<void> {
    if (this.revisando()) return;
    this.error.set('');
    if (d === 'b') this.buf.update((b) => b.slice(0, -1));
    else if (this.buf().length < 4) this.buf.update((b) => b + d);
    if (this.buf().length !== 4) return;
    this.revisando.set(true);
    const msj = await this.verificar()(this.buf()).catch(() => 'No hay conexión con la base de datos');
    this.revisando.set(false);
    if (msj) {
      this.error.set(msj);
      this.buf.set('');
    }
  }

  @HostListener('document:keydown', ['$event'])
  protected tecla(e: KeyboardEvent): void {
    if ((e.target as HTMLElement).tagName === 'INPUT') return;
    if (/^[0-9]$/.test(e.key)) {
      e.preventDefault();
      this.tocar(e.key);
    } else if (e.key === 'Backspace') {
      e.preventDefault();
      this.tocar('b');
    }
  }
}
