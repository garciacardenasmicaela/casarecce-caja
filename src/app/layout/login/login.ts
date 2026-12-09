import { Component, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Icono } from '../../components/icono/icono';
import { PadPin } from '../../components/pad-pin/pad-pin';
import { ROLES, Rol } from '../../core/models';
import { CuentaService } from '../../services/cuenta.service';
import { SesionService } from '../../services/sesion.service';
import { UiService } from '../../services/ui.service';

/** Pantalla de entrada: elegir quién usa el sistema y poner la clave (la verifica la base). */
@Component({
  selector: 'app-login',
  imports: [Icono, PadPin],
  templateUrl: './login.html',
  styleUrl: './login.scss',
})
export class Login {
  protected readonly sesion = inject(SesionService);
  private readonly cuenta = inject(CuentaService);
  private readonly ui = inject(UiService);
  private readonly router = inject(Router);
  protected readonly quien = signal<Rol | null>(null);
  protected readonly roles = ROLES;

  /** Lo usa el teclado: devuelve el error o null si entró. */
  protected readonly verificar = async (clave: string): Promise<string | null> => {
    const q = this.quien();
    if (!q) return 'Elegí quién sos';
    const error = await this.sesion.entrar(q, clave);
    if (!error) {
      this.quien.set(null);
      this.router.navigateByUrl('/inicio');
    }
    return error;
  };

  protected desconectar(): void {
    this.ui.confirmar({
      titulo: 'Desconectar esta computadora',
      html: 'Para volver a usar la caja acá vas a necesitar el email y la contraseña de la cuenta del local.',
      si: 'Sí, desconectar',
      peligro: true,
      accion: () => this.cuenta.desconectar(),
    });
  }
}
