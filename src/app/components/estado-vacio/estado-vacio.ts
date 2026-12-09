import { Component, input } from '@angular/core';
import { Icono } from '../icono/icono';

/** Mensaje gris para cuando no hay nada que mostrar. El texto va adentro de la etiqueta. */
@Component({
  selector: 'app-estado-vacio',
  imports: [Icono],
  templateUrl: './estado-vacio.html',
})
export class EstadoVacio {
  readonly icono = input<string | null>(null);
}
