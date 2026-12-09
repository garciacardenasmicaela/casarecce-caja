import { Component, effect, inject } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterOutlet } from '@angular/router';
import { AvisoFlotante } from '../../components/aviso-flotante/aviso-flotante';
import { BarraSuperior } from '../../components/barra-superior/barra-superior';
import { IconosSprite } from '../../components/iconos-sprite/iconos-sprite';
import { MenuLateral } from '../../components/menu-lateral/menu-lateral';
import { Modal } from '../../components/modal/modal';
import { CierreAuto } from '../../components/ventanas/cierre-auto/cierre-auto';
import { ColaService, VentaEnCola } from '../../services/cola.service';
import { CuentaService } from '../../services/cuenta.service';
import { DatosService } from '../../services/datos.service';
import { RelojService } from '../../services/reloj.service';
import { SesionService } from '../../services/sesion.service';
import { UiService } from '../../services/ui.service';
import { Conectar } from '../conectar/conectar';
import { Login } from '../login/login';
import { Pesos } from '../../shared/pesos/pesos';

/**
 * Marco de la aplicación. Muestra, según corresponda:
 * conectar la computadora → elegir quién usa el sistema → menú + pantalla abierta.
 */
@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, DatePipe, Pesos, MenuLateral, BarraSuperior, IconosSprite, Modal, AvisoFlotante, Login, Conectar],
  templateUrl: './shell.html',
  styleUrl: './shell.scss',
})
export class Shell {
  protected readonly cuenta = inject(CuentaService);
  protected readonly datos = inject(DatosService);
  protected readonly sesion = inject(SesionService);
  protected readonly cola = inject(ColaService);
  private readonly ui = inject(UiService);
  private readonly reloj = inject(RelojService);

  constructor() {
    // Al pasar la medianoche se revisan los cierres (los hace la base a las 00:00).
    effect(() => {
      this.reloj.ahora();
      this.datos.revisarMedianoche();
    });
    // Si se cerró algún día mientras tanto, se avisa.
    effect(() => {
      const n = this.datos.cierresNuevos();
      if (n && this.sesion.usuario() && !this.ui.ventana()) {
        this.datos.cierresNuevos.set(null);
        this.ui.abrir(CierreAuto, { nuevos: n }, true);
      }
    });
  }

  protected detalle(v: VentaEnCola): string {
    return v.evento.items.map((i) => `${i.cant} × ${i.nombre ?? ''}`).join(', ');
  }

  protected reintentar(): void {
    this.datos.cargar().catch(() => undefined);
  }
}
