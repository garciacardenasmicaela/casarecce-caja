import { Component, computed, inject } from '@angular/core';
import { DatosService } from '../../../services/datos.service';
import { OperacionesService } from '../../../services/operaciones.service';
import { Pesos } from '../../../shared/pesos/pesos';

/** Cartelito con el fondo inicial del día (o el aviso de que falta cargarlo). */
@Component({
  selector: 'app-chip-fondo',
  imports: [Pesos],
  templateUrl: './chip-fondo.html',
  styleUrl: './chip-fondo.scss',
})
export class ChipFondo {
  private readonly datos = inject(DatosService);
  protected readonly op = inject(OperacionesService);
  protected readonly fondo = computed(() => {
    return this.datos.config().fondos[this.datos.hoy()] ?? null;
  });
}
