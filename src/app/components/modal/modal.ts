import { Component, effect, ElementRef, HostListener, inject, untracked, viewChild } from '@angular/core';
import { NgComponentOutlet } from '@angular/common';
import { UiService } from '../../services/ui.service';
import { PadPin } from '../pad-pin/pad-pin';

/** Lo que se puede enfocar con Tab dentro de la ventana. */
const ENFOCABLES =
  'a[href],button:not([disabled]),input:not([disabled]):not([type=hidden]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

/**
 * La ventana que aparece encima de la pantalla. Muestra lo que pida UiService:
 * una confirmación, el teclado para la clave del dueño o un formulario.
 *
 * Accesibilidad: al abrir, el foco va al primer campo; con Tab y Shift+Tab el foco da la vuelta
 * dentro de la ventana (no se escapa a la pantalla de atrás); Escape la cierra; y al cerrar,
 * el foco vuelve al botón que la abrió.
 */
@Component({
  selector: 'app-modal',
  imports: [NgComponentOutlet, PadPin],
  templateUrl: './modal.html',
})
export class Modal {
  protected readonly ui = inject(UiService);
  private readonly caja = viewChild<ElementRef<HTMLElement>>('caja');
  /** Dónde estaba el foco antes de abrir, para devolverlo al cerrar. */
  private focoAnterior: HTMLElement | null = null;

  constructor() {
    effect(() => {
      const abierta = !!this.ui.ventana();
      const el = this.caja()?.nativeElement;
      untracked(() => {
        if (abierta && el) {
          if (!this.focoAnterior) this.focoAnterior = document.activeElement as HTMLElement | null;
          // El cursor queda en el primer campo (o en el botón principal de una confirmación)
          setTimeout(() => {
            // El título de la ventana es su nombre para los lectores de pantalla
            const titulo = el.querySelector('h2');
            if (titulo) titulo.id = 'modal-titulo';
            const primero = el.querySelector<HTMLElement>('[data-foco],input:not([type=file]),select,textarea,button:not(.btn-suave)');
            (primero ?? el).focus();
          });
        } else if (!abierta && this.focoAnterior) {
          const volver = this.focoAnterior;
          this.focoAnterior = null;
          setTimeout(() => volver.isConnected && volver.focus());
        }
      });
    });
  }

  /** Tocar afuera de la ventana la cierra. */
  protected tocarFondo(e: MouseEvent): void {
    if (e.target === e.currentTarget) this.ui.cerrar();
  }

  protected aceptar(accion: () => void): void {
    this.ui.cerrar();
    accion();
  }

  @HostListener('document:keydown.escape')
  protected escape(): void {
    if (this.ui.ventana()) this.ui.cerrar();
  }

  /** Tab y Shift+Tab dan la vuelta dentro de la ventana. */
  @HostListener('document:keydown.tab', ['$event'])
  @HostListener('document:keydown.shift.tab', ['$event'])
  protected tab(e: KeyboardEvent): void {
    const el = this.caja()?.nativeElement;
    if (!this.ui.ventana() || !el) return;
    const lista = [...el.querySelectorAll<HTMLElement>(ENFOCABLES)].filter((x) => x.offsetParent !== null || x === document.activeElement);
    if (!lista.length) return e.preventDefault();
    const primero = lista[0];
    const ultimo = lista[lista.length - 1];
    const activo = document.activeElement as HTMLElement | null;
    const adentro = !!activo && el.contains(activo);
    if (e.shiftKey && (activo === primero || !adentro)) {
      e.preventDefault();
      ultimo.focus();
    } else if (!e.shiftKey && (activo === ultimo || !adentro)) {
      e.preventDefault();
      primero.focus();
    }
  }
}
