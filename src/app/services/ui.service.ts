import { Injectable, Type, signal } from '@angular/core';
import { Rol } from '../core/models';
import { mensajeError } from './datos.service';

export type Ventana =
  | { tipo: 'confirmar'; titulo: string; html: string; si: string; peligro?: boolean; accion: () => void }
  | { tipo: 'pin'; titulo: string; sub: string; quien: Rol; verificar: (clave: string) => Promise<string | null> }
  | { tipo: 'componente'; componente: Type<unknown>; inputs?: Record<string, unknown>; ancho?: boolean };

export interface BotonMensaje {
  texto: string;
  accion: () => void;
  /** Botón grande y claro (ej. "Deshacer"). */
  principal?: boolean;
}

export interface Mensaje {
  texto: string;
  error: boolean;
  botones: BotonMensaje[];
  /** Mensaje más grande, para lo importante (ej. después de cobrar). */
  grande: boolean;
  /** Segundos que se ve (para mostrar la cuenta regresiva del "Deshacer"). */
  segundos: number;
}

/**
 * Lo que aparece "encima" de la pantalla: mensajes cortos abajo ("Venta cobrada")
 * y ventanas (confirmaciones, clave del dueño, formularios).
 */
@Injectable({ providedIn: 'root' })
export class UiService {
  readonly mensaje = signal<Mensaje | null>(null);
  readonly ventana = signal<Ventana | null>(null);
  private temporizador?: ReturnType<typeof setTimeout>;

  avisar(
    texto: string,
    opciones: { error?: boolean; boton?: BotonMensaje; botones?: BotonMensaje[]; grande?: boolean; segundos?: number } = {},
  ): void {
    const botones = opciones.botones ?? (opciones.boton ? [opciones.boton] : []);
    const segundos = opciones.segundos ?? (botones.length ? 9 : opciones.error ? 6 : 3.2);
    this.mensaje.set({ texto, error: !!opciones.error, botones, grande: !!opciones.grande, segundos });
    clearTimeout(this.temporizador);
    this.temporizador = setTimeout(() => this.mensaje.set(null), segundos * 1000);
  }

  cerrarMensaje(): void {
    clearTimeout(this.temporizador);
    this.mensaje.set(null);
  }

  confirmar(c: { titulo: string; html: string; si?: string; peligro?: boolean; accion: () => void }): void {
    this.ventana.set({ tipo: 'confirmar', si: 'Sí, confirmar', ...c });
  }

  /** Pide una clave de 4 números. `verificar` devuelve un mensaje de error, o null si estaba bien. */
  pedirPin(quien: Rol, titulo: string, sub: string, verificar: (clave: string) => Promise<string | null>): void {
    this.ventana.set({ tipo: 'pin', quien, titulo, sub, verificar });
  }

  /** Abre un formulario (o cualquier componente) en una ventana. */
  abrir(componente: Type<unknown>, inputs?: Record<string, unknown>, ancho = false): void {
    this.ventana.set({ tipo: 'componente', componente, inputs, ancho });
  }

  cerrar(): void {
    this.ventana.set(null);
  }

  /** true mientras se espera una respuesta de la base (para desactivar botones). */
  readonly ocupado = signal(false);

  /**
   * Hace algo que va a la base de datos. Si sale bien, cierra la ventana y muestra `ok`;
   * si falla, muestra el error y deja la ventana abierta para corregir. Devuelve si salió bien.
   */
  async intentar(accion: () => Promise<unknown>, ok?: string, cerrarVentana = true): Promise<boolean> {
    if (this.ocupado()) return false;
    this.ocupado.set(true);
    try {
      await accion();
      if (cerrarVentana) this.cerrar();
      if (ok) this.avisar(ok);
      return true;
    } catch (e) {
      this.avisar(mensajeError(e), { error: true });
      return false;
    } finally {
      this.ocupado.set(false);
    }
  }
}
