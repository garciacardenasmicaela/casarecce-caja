import { Component, computed, inject } from '@angular/core';
import { Router } from '@angular/router';
import { Icono } from '../../components/icono/icono';
import { FormInsumo } from '../../components/ventanas/form-insumo/form-insumo';
import { FormProducto } from '../../components/ventanas/form-producto/form-producto';
import { FormReceta } from '../../components/ventanas/form-receta/form-receta';
import { DatosService } from '../../services/datos.service';
import { IdPaso, PrimerosPasosService } from '../../services/primeros-pasos.service';
import { UiService } from '../../services/ui.service';

/**
 * Primeros pasos: un paso a paso para cargar los datos reales del local
 * (y borrar los de ejemplo). Cada paso se marca solo cuando ya está hecho.
 */
@Component({
  selector: 'app-primeros-pasos',
  imports: [Icono],
  templateUrl: './primeros-pasos.html',
  styleUrl: './primeros-pasos.scss',
})
export class PrimerosPasos {
  protected readonly datos = inject(DatosService);
  protected readonly guia = inject(PrimerosPasosService);
  private readonly ui = inject(UiService);
  private readonly router = inject(Router);

  /** El primer paso que falta: se muestra abierto y resaltado. */
  protected readonly actual = computed(() => this.guia.pasos().find((p) => !p.hecho)?.id ?? null);
  protected readonly sinVence = computed(() => this.datos.productos().filter((p) => !p.diasVence));

  protected hacer(id: IdPaso): void {
    switch (id) {
      case 'ejemplo':
        return this.ui.confirmar({
          titulo: 'Borrar los datos de ejemplo',
          html: 'Se borran la mercadería y las recetas <b>de prueba</b> que nunca se usaron. Tus productos, ventas y lo que ya cargaste no se tocan.',
          si: 'Sí, borrar los de ejemplo',
          peligro: true,
          accion: () =>
            this.ui.intentar(async () => {
              const r = await this.datos.ejecutar<{ recetas: number; insumos: number }>('borrar_datos_ejemplo');
              this.ui.avisar(`Listo: se borraron ${r.insumos} mercaderías y ${r.recetas} recetas de ejemplo`);
            }),
        });
      case 'mercaderia':
        return this.ui.abrir(FormInsumo, { insumo: null });
      case 'recetas':
        return this.ui.abrir(FormReceta, { receta: null }, true);
      case 'productos':
        this.router.navigateByUrl('/stock');
        return;
      case 'vencimientos': {
        const p = this.sinVence()[0];
        if (p) this.ui.abrir(FormProducto, { producto: p });
        return;
      }
      case 'claves':
        this.router.navigateByUrl('/mas');
        return;
    }
  }

  protected readonly textoBoton: Record<IdPaso, string> = {
    ejemplo: 'Borrar datos de ejemplo',
    mercaderia: 'Agregar mercadería',
    recetas: 'Agregar una receta',
    productos: 'Ver mis productos',
    vencimientos: 'Completar el siguiente',
    claves: 'Cambiar claves',
  };

  /** Ya está todo: deja de aparecer el aviso en Inicio. */
  protected terminar(): void {
    this.ui.intentar(
      async () => {
        await this.datos.escribir((sb) => sb.from('caja_config').update({ carga_inicial_lista: true }).eq('id', 1));
        this.datos.reg('Terminó la carga inicial', this.guia.progreso(), 'otro');
        this.router.navigateByUrl('/inicio');
      },
      '¡Listo! La caja ya tiene tus datos',
      false,
    );
  }
}
