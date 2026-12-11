import { Component, computed, inject, input } from '@angular/core';
import { Icono } from '../../components/icono/icono';
import { Tutorial } from '../../components/tutorial/tutorial';
import { PasoTutorial } from '../../core/models';
import { MESES, conMayuscula, inicioDia, isoDia } from '../../core/utils/fechas';
import { DatosService } from '../../services/datos.service';
import { HistorialService, TipoPeriodo, VistaHistorial } from '../../services/historial.service';
import { UiService } from '../../services/ui.service';
import { Movimientos } from './movimientos/movimientos';
import { PorProducto } from './por-producto/por-producto';
import { ResumenPeriodo } from './resumen/resumen';

/** Historial: elegir el período (día, semana, mes, año) y ver resumen, movimientos o por producto. */
@Component({
  selector: 'app-historial',
  imports: [Icono, Tutorial, ResumenPeriodo, Movimientos, PorProducto],
  templateUrl: './historial.html',
  styleUrl: './historial.scss',
})
export class Historial {
  protected readonly h = inject(HistorialService);
  protected readonly datos = inject(DatosService);
  private readonly ui = inject(UiService);

  protected readonly tipos: [TipoPeriodo, string][] = [
    ['dia', 'Día'],
    ['semana', 'Semana'],
    ['mes', 'Mes'],
    ['año', 'Año'],
  ];
  /** La misma pantalla sirve para dos ítems del menú: Historial (los movimientos) y Métricas (resumen y por producto). */
  readonly modo = input<'historial' | 'metricas'>('historial');
  protected readonly vistas = computed<[VistaHistorial, string][]>(() =>
    this.modo() === 'historial'
      ? [['movs', 'Movimientos']]
      : [
          ['resumen', 'Resumen'],
          ['prods', 'Por producto'],
        ],
  );
  /** Lo que se ve: en Historial siempre los movimientos; en Métricas, el resumen o por producto. */
  protected readonly vistaActual = computed<VistaHistorial>(() => {
    if (this.modo() === 'historial') return 'movs';
    return this.h.vista() === 'movs' ? 'resumen' : this.h.vista();
  });
  protected readonly meses = MESES.map(conMayuscula);
  protected readonly hoyIso = this.datos.hoy;
  protected readonly refIso = computed(() => isoDia(this.h.ref()));

  protected cambiarTipo(t: TipoPeriodo): void {
    this.h.tipo.set(t);
    this.h.mas.set(10);
    this.h.filtro.set('todo');
  }
  protected cambiarVista(v: VistaHistorial): void {
    this.h.vista.set(v);
    this.h.mas.set(10);
  }
  protected hoy(): void {
    this.h.ref.set(inicioDia(new Date()));
    this.h.mas.set(10);
  }
  protected elegirFecha(valor: string): void {
    const [y, m, d] = valor.split('-').map(Number);
    if (!y) return;
    const f = new Date(y, m - 1, d);
    if (f.getTime() > Date.now()) return this.ui.avisar('Esa fecha todavía no llegó');
    this.h.ref.set(f);
    this.h.mas.set(10);
  }
  protected elegirMes(m: string): void {
    this.h.ref.set(new Date(this.h.ref().getFullYear(), Number(m), 1));
  }
  protected elegirAnio(y: string): void {
    this.h.ref.set(new Date(Number(y), this.h.ref().getMonth(), 1));
  }

  protected readonly tutorial = computed(() =>
    this.pasos.filter(([t]) => (this.modo() === 'historial' ? !['Resumen', 'Por producto'].includes(t) : t !== 'Movimientos')),
  );
  private readonly pasos: PasoTutorial[] = [
    [
      'Arriba: elegí el período',
      'Día, Semana, Mes o Año. Con “Anterior” y “Siguiente” pasás al período de al lado, o elegí una fecha. “Hoy” vuelve al día de hoy.',
    ],
    ['Resumen', 'Los 3 números grandes: Vendiste, Gastaste en mercadería y Ganancia. Abajo, el gráfico y lo que más se vendió.'],
    ['Movimientos', 'Cada venta, producción, compra o imprevisto con su hora, de a 10. Filtrá por tipo y descargá para Excel.'],
    ['Por producto', 'Una tarjeta por producto: cuánto se fabricó, cuánto costó, cuánto se vendió y cuánto se gana por caja.'],
    ['Colores', 'Verde = ventas, violeta = producción, naranja = compras, rojo = imprevistos o pérdidas.'],
    ['Cierre del día y del año', 'Cada día se cierra solo a las 00:00 y cada año el 31/12, con el arqueo y el balance de stock.'],
  ];
}
