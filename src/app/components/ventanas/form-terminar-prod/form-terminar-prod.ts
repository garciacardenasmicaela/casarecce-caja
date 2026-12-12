import { Component, computed, inject } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { horaMinutos } from '../../../core/utils/fechas';
import { DatosService } from '../../../services/datos.service';
import { UiService } from '../../../services/ui.service';
import { Icono } from '../../icono/icono';

/** Terminar el día de producción, con una nota opcional (quién trabajó, qué pasó con la máquina…). */
@Component({
  selector: 'app-form-terminar-prod',
  imports: [ReactiveFormsModule, Icono],
  template: `
    <h2>Terminar la producción de hoy</h2>
    <p class="muted" style="margin-bottom: 0.8rem">
      Empezó a las <b>{{ inicio() }}</b> · se registraron <b>{{ cuantas() }}</b> {{ cuantas() === 1 ? 'producción' : 'producciones' }}. Lo
      que sobró de masa o relleno queda guardado en Stock. Si algo se tiró, anotalo antes con “Registrar desperdicio”.
    </p>
    <label class="campo"
      >Notas del día <small>(opcional)</small>
      <textarea
        class="in"
        rows="3"
        maxlength="500"
        [formControl]="notas"
        placeholder="Ej: Trabajaron Juan y Ana. La máquina se trabó a media mañana."
      ></textarea>
    </label>
    <div class="pie">
      <button type="button" class="btn btn-suave" (click)="ui.cerrar()">Volver</button>
      <button type="button" class="btn btn-red" [disabled]="ui.ocupado()" (click)="terminar()">
        <app-icono nombre="check" />Terminar producción
      </button>
    </div>
  `,
})
export class FormTerminarProd {
  protected readonly datos = inject(DatosService);
  protected readonly ui = inject(UiService);
  protected readonly notas = new FormControl('', { nonNullable: true });
  protected readonly inicio = computed(() => {
    const j = this.datos.jornadaHoy();
    return j ? horaMinutos(j.inicio) : '—';
  });
  protected readonly cuantas = computed(() => this.datos.eventosHoy().filter((e) => e.tipo === 'prod').length);

  protected terminar(): void {
    this.ui.intentar(
      () => this.datos.ejecutar('terminar_produccion', { p_notas: this.notas.value }),
      'Producción del día terminada y guardada',
    );
  }
}
