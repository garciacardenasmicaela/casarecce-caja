import { Component, computed, inject, input } from '@angular/core';
import { Router } from '@angular/router';
import { conMayuscula, deIso, fechaLarga } from '../../../core/utils/fechas';
import { DatosService } from '../../../services/datos.service';
import { HistorialService } from '../../../services/historial.service';
import { UiService } from '../../../services/ui.service';
import { Pesos } from '../../../shared/pesos/pesos';

/** Aviso de que el día (o el año) se cerró solo, con sus números. */
@Component({
  selector: 'app-cierre-auto',
  imports: [Pesos],
  templateUrl: './cierre-auto.html',
})
export class CierreAuto {
  private readonly datos = inject(DatosService);
  private readonly historial = inject(HistorialService);
  private readonly router = inject(Router);
  protected readonly ui = inject(UiService);
  readonly nuevos = input.required<{ dias: string[]; anios: number[] }>();

  protected readonly anio = computed(() => this.nuevos().anios.at(-1) ?? null);
  protected readonly cAnio = computed(() => (this.anio() ? this.datos.cierres().anios[this.anio()!] : null));
  protected readonly k = computed(() => this.nuevos().dias.at(-1)!);
  protected readonly cDia = computed(() => this.datos.cierres().dias[this.k()]);
  protected readonly fecha = computed(() => conMayuscula(fechaLarga(deIso(this.k()))));

  protected verDia(): void {
    this.ui.cerrar();
    this.historial.ir('dia', deIso(this.k()));
    this.router.navigateByUrl('/historial');
  }
  protected verAnio(): void {
    this.ui.cerrar();
    this.historial.ir('año', new Date(this.anio()!, 0, 1));
    this.router.navigateByUrl('/historial');
  }
}
