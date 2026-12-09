import { Component, computed, inject } from '@angular/core';
import { Icono } from '../../../components/icono/icono';
import { MEDIOS } from '../../../core/models';
import { dosCifras, inicioDia, isoDia, mismoDia, sumaDias } from '../../../core/utils/fechas';
import { restan } from '../../../core/utils/formatos';
import { DatosService } from '../../../services/datos.service';
import { HistorialService } from '../../../services/historial.service';
import { RelojService } from '../../../services/reloj.service';
import { Pesos } from '../../../shared/pesos/pesos';

/** Estado del cierre del período: día cerrado / abierto, año cerrado / en curso, o cuántos días cerrados. */
@Component({
  selector: 'app-cierre-periodo',
  imports: [Icono, Pesos],
  templateUrl: './cierre-periodo.html',
})
export class CierrePeriodo {
  private readonly datos = inject(DatosService);
  private readonly reloj = inject(RelojService);
  protected readonly h = inject(HistorialService);
  protected readonly medios = MEDIOS;

  protected readonly dia = computed(() => {
    const [ini, fin] = this.h.rango();
    const ahora = this.reloj.ahora();
    const c = this.datos.cierres().dias[isoDia(ini)] ?? null;
    return {
      c,
      cerroEl: `${dosCifras(fin.getDate())}/${dosCifras(fin.getMonth() + 1)}`,
      abierto: !c && mismoDia(ini, ahora),
      faltan: restan(fin.getTime() - ahora.getTime()),
      arqueo: this.datos.config().arqueos[isoDia(ini)] ?? null,
    };
  });

  protected readonly anio = computed(() => {
    const ahora = this.reloj.ahora();
    const y = this.h.rango()[0].getFullYear();
    const c = this.datos.cierres().anios[y] ?? null;
    const cierre = new Date(y, 11, 31, 23, 59);
    const ms = cierre.getTime() - ahora.getTime();
    return {
      y,
      c,
      enCurso: !c && y === ahora.getFullYear(),
      falta: ms < 86400e3 ? `falta ${restan(ms)}` : `faltan ${Math.ceil(ms / 86400e3)} días`,
    };
  });

  protected readonly cerrados = computed(() => {
    const [ini, fin] = this.h.rango();
    const hoy0 = inicioDia(new Date());
    const tope = fin < hoy0 ? fin : hoy0;
    let n = 0;
    for (let d = new Date(ini); d < tope; d = sumaDias(d, 1)) if (this.datos.cierres().dias[isoDia(d)]) n++;
    return { n, total: Math.max(0, Math.round((fin.getTime() - ini.getTime()) / 86400e3)) };
  });
}
