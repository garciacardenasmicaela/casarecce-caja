import { Component, computed, inject, signal } from '@angular/core';
import { conMayuscula, fechaLarga, horaMinutos } from '../../core/utils/fechas';
import { PreferenciasService } from '../../services/preferencias.service';
import { RelojService } from '../../services/reloj.service';

/** Barra de arriba: estado de la caja, tamaño de letra, fecha y hora. */
@Component({
  selector: 'app-barra-superior',
  templateUrl: './barra-superior.html',
  styleUrl: './barra-superior.scss',
})
export class BarraSuperior {
  protected readonly prefs = inject(PreferenciasService);
  private readonly reloj = inject(RelojService);

  protected readonly fecha = computed(() => conMayuscula(fechaLarga(this.reloj.ahora())));
  protected readonly hora = computed(() => horaMinutos(this.reloj.ahora()));
  protected readonly sinInternet = signal(!navigator.onLine);

  constructor() {
    window.addEventListener('online', () => this.sinInternet.set(false));
    window.addEventListener('offline', () => this.sinInternet.set(true));
  }
}
