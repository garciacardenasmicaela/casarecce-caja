import { Component, input } from '@angular/core';
import { Icono } from '../icono/icono';

/** Botón grande de Inicio: ícono, título y explicación corta. Se usa sobre un <button class="gran-btn">. */
@Component({
  selector: '[app-boton-grande]',
  imports: [Icono],
  templateUrl: './boton-grande.html',
  styleUrl: './boton-grande.scss',
})
export class BotonGrande {
  readonly icono = input.required<string>();
  readonly titulo = input.required<string>();
  readonly detalle = input<string>('');
}
