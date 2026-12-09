import { Component, inject, input } from '@angular/core';
import { PasoTutorial } from '../../core/models';
import { PreferenciasService } from '../../services/preferencias.service';
import { Icono } from '../icono/icono';

/** Explicación paso a paso que va abajo de cada pantalla. Se puede abrir y cerrar. */
@Component({
  selector: 'app-tutorial',
  imports: [Icono],
  templateUrl: './tutorial.html',
  styleUrl: './tutorial.scss',
})
export class Tutorial {
  protected readonly prefs = inject(PreferenciasService);
  readonly titulo = input.required<string>();
  readonly pasos = input.required<PasoTutorial[]>();

  protected alCambiar(e: Event): void {
    this.prefs.tutorialCerrado.set(!(e.target as HTMLDetailsElement).open);
  }
}
