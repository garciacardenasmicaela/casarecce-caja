import { Component, input } from '@angular/core';

/** Título con número en círculo rojo ("1 · Tocá lo que lleva el cliente"). Se usa sobre un <h2 class="paso-t">. */
@Component({
  selector: '[app-titulo-paso]',
  templateUrl: './titulo-paso.html',
  styleUrl: './titulo-paso.scss',
})
export class TituloPaso {
  readonly numero = input.required<number>();
}
