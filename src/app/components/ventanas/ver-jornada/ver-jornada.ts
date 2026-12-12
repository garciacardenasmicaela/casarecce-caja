import { Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { Jornada } from '../../../core/models';
import { sueltoTxt } from '../../../core/remanentes';
import { fechaLarga, horaMinutos } from '../../../core/utils/fechas';
import { cantTxt, num, plural } from '../../../core/utils/formatos';
import { DatosService } from '../../../services/datos.service';
import { UiService } from '../../../services/ui.service';
import { Pesos } from '../../../shared/pesos/pesos';

interface Resumen {
  producido: {
    nombre: string;
    prep: boolean;
    unidad: string;
    suelto: 'unidad' | 'plancha';
    esperado: number;
    real: number;
    remanente: number;
    costo: number;
    hora: string;
  }[];
  usado: { nombre: string; unidad: string; cantidad: number; costo: number }[];
  tirado: { nombre: string; unidad: string; cantidad: number; costo: number; motivo: string }[];
  remanentes: { nombre: string; cantidad: number; motivo: string; nota: string | null }[];
}

/** Todo lo de un día de producción: qué se hizo, qué dio la máquina, qué sobró, qué se usó y qué se tiró. */
@Component({
  selector: 'app-ver-jornada',
  imports: [Pesos],
  templateUrl: './ver-jornada.html',
  styles: `
    h3 {
      margin: 1.1rem 0 0.4rem;
    }
    .dif {
      font-weight: 700;
    }
  `,
})
export class VerJornada implements OnInit {
  protected readonly datos = inject(DatosService);
  protected readonly ui = inject(UiService);
  readonly jornada = input.required<Jornada>();

  protected readonly r = signal<Resumen | null>(null);
  protected readonly error = signal(false);
  protected readonly cantTxt = cantTxt;

  protected readonly titulo = computed(() => {
    const [y, m, d] = this.jornada().dia.split('-').map(Number);
    return fechaLarga(new Date(y, m - 1, d));
  });
  protected readonly horario = computed(() => {
    const j = this.jornada();
    return `De ${horaMinutos(j.inicio)} a ${j.fin ? horaMinutos(j.fin) : '(sigue en curso)'}`;
  });
  protected readonly filas = computed(() =>
    (this.r()?.producido ?? []).map((x) => {
      const esperado = num(x.esperado);
      const real = num(x.real);
      const cant = (q: number) => (x.prep ? cantTxt(q, x.unidad) : `${q} ${plural(x.unidad, q)}`);
      return {
        ...x,
        hora: horaMinutos(new Date(x.hora).getTime()),
        esp: cant(esperado),
        salio: cant(real),
        dif: real - esperado,
        difTxt: real === esperado ? 'justo' : (real > esperado ? '+' : '−') + cant(Math.abs(real - esperado)),
        rem: num(x.remanente) ? sueltoTxt(num(x.remanente), x.suelto) : '',
      };
    }),
  );
  protected readonly totales = computed(() => {
    const r = this.r();
    if (!r) return { costo: 0, usado: 0, tirado: 0 };
    return {
      costo: r.producido.filter((x) => !x.prep).reduce((s, x) => s + num(x.costo), 0),
      usado: r.usado.reduce((s, x) => s + num(x.costo), 0),
      tirado: r.tirado.reduce((s, x) => s + num(x.costo), 0),
    };
  });
  protected remTxt(x: Resumen['remanentes'][number]): string {
    const q = num(x.cantidad);
    const que = x.motivo === 'sobrante' ? 'Sobró' : x.motivo === 'armó cajas' ? 'Se armaron cajas' : 'Se sacó';
    return `${que}: ${q > 0 ? '+' : '−'}${Math.abs(q)}${x.nota ? ' · ' + x.nota : ''}`;
  }

  async ngOnInit(): Promise<void> {
    try {
      this.r.set(await this.datos.ejecutar<Resumen>('resumen_jornada', { p_id: this.jornada().id }, false));
    } catch {
      this.error.set(true);
    }
  }
}
