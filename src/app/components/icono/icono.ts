import { Component, input } from '@angular/core';

/** Un ícono del sistema. Ej: <app-icono nombre="caja" /> */
@Component({
  selector: 'app-icono',
  templateUrl: './icono.html',
})
export class Icono {
  readonly nombre = input.required<string>();
}
