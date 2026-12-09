import { Component, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Aviso } from '../../core/models';
import { Icono } from '../icono/icono';

/** Un aviso de Inicio (ej: "Agotado: Lasagna"), con botón que lleva a la pantalla que corresponde. */
@Component({
  selector: '[app-aviso-card]',
  imports: [RouterLink, Icono],
  templateUrl: './aviso-card.html',
  host: { class: 'aviso-card', '[class.rojo]': "aviso().tipo === 'rojo'", '[class.ok]': "aviso().tipo === 'ok'" },
})
export class AvisoCard {
  readonly aviso = input.required<Aviso>();
  /** Si se puede borrar (muestra la ×). */
  readonly borrable = input(false);
  readonly borrar = output<void>();
}
