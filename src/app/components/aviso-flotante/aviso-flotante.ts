import { Component, inject } from '@angular/core';
import { UiService } from '../../services/ui.service';
import { Icono } from '../icono/icono';

/** Mensaje corto que aparece abajo unos segundos ("Venta cobrada: $ 29.400"). */
@Component({
  selector: 'app-aviso-flotante',
  imports: [Icono],
  templateUrl: './aviso-flotante.html',
  styleUrl: './aviso-flotante.scss',
})
export class AvisoFlotante {
  protected readonly ui = inject(UiService);
}
