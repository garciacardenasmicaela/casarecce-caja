import { medioTxt, resumen } from '../../../core/calculos';
import { Component, computed, inject } from '@angular/core';
import { EstadoVacio } from '../../../components/estado-vacio/estado-vacio';
import { EventoFila } from '../../../components/evento-fila/evento-fila';
import { Icono } from '../../../components/icono/icono';
import { Evento } from '../../../core/models';
import { dosCifras, fechaLarga, horaMinutos, isoDia } from '../../../core/utils/fechas';
import { cantTxt, descargar, pesos } from '../../../core/utils/formatos';
import { DatosService } from '../../../services/datos.service';
import { FiltroHistorial, HistorialService } from '../../../services/historial.service';
import { OperacionesService } from '../../../services/operaciones.service';
import { SesionService } from '../../../services/sesion.service';
import { UiService } from '../../../services/ui.service';

/** Pestaña "Movimientos": cada venta, producción, compra o imprevisto, de a 10, con filtro y Excel. */
@Component({
  selector: 'app-movimientos',
  imports: [EventoFila, EstadoVacio, Icono],
  templateUrl: './movimientos.html',
  styleUrl: './movimientos.scss',
})
export class Movimientos {
  protected readonly h = inject(HistorialService);
  private readonly datos = inject(DatosService);
  private readonly ui = inject(UiService);
  protected readonly sesion = inject(SesionService);
  protected readonly op = inject(OperacionesService);

  protected readonly filtros: [FiltroHistorial, string][] = [
    ['todo', 'Todo'],
    ['venta', 'Ventas'],
    ['prod', 'Producción'],
    ['compra', 'Compras'],
    ['imprevisto', 'Imprevistos'],
  ];
  protected readonly cuenta = (f: FiltroHistorial) => this.h.eventos().filter((e) => this.h.coincide(e, f)).length;
  protected readonly lista = computed(() => this.h.eventos().filter((e) => this.h.coincide(e, this.h.filtro())));
  protected readonly conDia = computed(() => this.h.tipo() !== 'dia');

  /** Los movimientos que se ven (los más nuevos primero), agrupados por día. */
  protected readonly grupos = computed(() => {
    const items = [...this.lista()].reverse().slice(0, this.h.mas());
    const grupos: { k: string; d: Date; ev: Evento[]; titulo: string; detalle: string }[] = [];
    for (const e of items) {
      const k = isoDia(new Date(e.t));
      let g = grupos[grupos.length - 1];
      if (!g || g.k !== k) grupos.push((g = { k, d: new Date(e.t), ev: [], titulo: fechaLarga(new Date(e.t)), detalle: '' }));
      g.ev.push(e);
    }
    for (const g of grupos) {
      const r = resumen(g.ev);
      g.detalle = r.nVentas ? `${r.nVentas} ${r.nVentas === 1 ? 'venta' : 'ventas'} · ${pesos(r.ventas)}` : `${g.ev.length} movimientos`;
    }
    return grupos;
  });

  /** Color del borde de la fila. */
  protected tipoFila(e: Evento): string {
    return e.tipo === 'cobro' ? 'venta' : e.tipo === 'merma' ? 'imprevisto' : e.tipo;
  }

  protected filtrar(f: FiltroHistorial): void {
    this.h.filtro.set(f);
    this.h.mas.set(10);
  }

  /** Descarga el período en un archivo que abre Excel. */
  protected excel(): void {
    const etiqueta = this.h.rango()[2];
    const tipoN: Record<string, string> = {
      venta: 'Venta',
      cobro: 'Cobro de saldo',
      prod: 'Producción',
      compra: 'Compra',
      imprevisto: 'Imprevisto',
      merma: 'Baja',
    };
    const importe = (e: Evento): number => {
      switch (e.tipo) {
        case 'venta':
          return e.anulada ? 0 : e.total;
        case 'cobro':
          return e.pagos.reduce((a, p) => a + p.monto, 0);
        case 'compra':
          return -e.monto;
        default:
          return -e.costo;
      }
    };
    const filas = [
      ['Fecha', 'Hora', 'Tipo', 'Detalle', 'Medio de pago', 'Importe', 'Estado'],
      ...this.h.eventos().map((e) => {
        const d = new Date(e.t);
        return [
          `${dosCifras(d.getDate())}/${dosCifras(d.getMonth() + 1)}/${d.getFullYear()}`,
          horaMinutos(e.t),
          tipoN[e.tipo],
          this.detalle(e),
          e.tipo === 'venta' || e.tipo === 'cobro' ? medioTxt(e) : '',
          importe(e),
          e.tipo === 'venta' && e.anulada ? 'Anulada' : '',
        ];
      }),
    ];
    const csv = filas.map((f) => f.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\r\n');
    const slug = etiqueta
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    descargar(`casarecce-historial-${slug}.csv`, '﻿' + csv, 'text/csv;charset=utf-8');
    this.datos.reg('Descargó el historial', etiqueta, 'otro');
    this.ui.avisar('Se descargó el archivo para Excel');
  }

  private detalle(e: Evento): string {
    const p = (id: string, guardado?: string) => guardado || this.datos.prod(id)?.nombre || '—';
    switch (e.tipo) {
      case 'venta':
        return e.items.map((x) => `${x.cant} x ${p(x.pid, x.nombre)}`).join(', ') + (e.saldo ? ` (seña de ${e.cliente})` : '');
      case 'cobro':
        return `Cobro de saldo de ${e.cliente}`;
      case 'prod':
        return e.ins
          ? `${cantTxt(e.unidades, this.datos.ins(e.ins)?.unidad ?? 'kg')} de ${p(e.prod, e.nombre)}`
          : `${e.unidades} x ${p(e.prod, e.nombre)}`;
      case 'merma':
        return `${e.cant} x ${p(e.prod, e.nombre)} (${e.motivo})`;
      case 'compra':
        return `${e.nombre} (${cantTxt(e.cant, e.unidad || 'u')})`;
      case 'imprevisto':
        return `${e.nombre} (${cantTxt(e.cant, e.unidad || 'u')}) ${e.motivo}`;
    }
  }
}
