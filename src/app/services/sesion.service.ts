import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { PERMISOS, ROLES, Rol } from '../core/models';
import { CuentaService } from './cuenta.service';
import { DatosService, ErrorCaja, mensajeError } from './datos.service';
import { SupabaseService } from './supabase.service';
import { UiService } from './ui.service';

/**
 * Quién usa la caja (dueño o cajero). La clave de 4 números la verifica la BASE DE DATOS,
 * y las reglas de la base deciden qué puede hacer cada uno.
 */
@Injectable({ providedIn: 'root' })
export class SesionService {
  private readonly sb = inject(SupabaseService).client;
  private readonly cuenta = inject(CuentaService);
  private readonly datos = inject(DatosService);
  private readonly ui = inject(UiService);

  readonly usuario = this.datos.usuario.asReadonly();
  readonly nombre = computed(() => (this.usuario() ? ROLES[this.usuario()!] : ''));
  readonly esDueno = computed(() => this.usuario() === 'dueno');
  /** true mientras se usen las claves de fábrica (1234 / 0000). */
  readonly clavesDeFabrica = signal(false);
  /** true mientras se revisa si ya había alguien adentro. */
  readonly revisando = signal(true);

  constructor() {
    // Cuando la computadora está conectada, preguntar a la base si ya había un rol activo.
    effect(() => {
      const s = this.cuenta.sesion();
      if (s === undefined) return;
      if (s === null) {
        this.datos.usuario.set(null);
        this.revisando.set(false);
        return;
      }
      this.retomar();
    });
  }

  private async retomar(): Promise<void> {
    this.revisando.set(true);
    try {
      const [{ data: rol }, { data: fabrica }] = await Promise.all([this.sb.rpc('rol_caja'), this.sb.rpc('claves_de_fabrica')]);
      this.clavesDeFabrica.set(!!fabrica);
      if (rol === 'dueno' || rol === 'cajero') {
        this.datos.usuario.set(rol);
        await this.datos.cerrarPendientes(true).catch(() => undefined);
      }
    } finally {
      this.revisando.set(false);
    }
  }

  /** Entrar con la clave. Devuelve un mensaje de error, o null si entró. */
  async entrar(quien: Rol, clave: string): Promise<string | null> {
    try {
      await this.datos.ejecutar('entrar_caja', { p_rol: quien, p_pin: clave }, false);
    } catch (e) {
      return mensajeError(e);
    }
    this.datos.usuario.set(quien);
    try {
      await this.datos.cerrarPendientes(true);
    } catch {
      /* el error ya queda en datos.error() */
    }
    return null;
  }

  async salir(): Promise<void> {
    this.ui.cerrar();
    await this.sb.rpc('salir_caja');
    this.datos.usuario.set(null);
    this.datos.vaciar();
    this.alSalir.forEach((f) => f());
  }

  /** Lo que hay que limpiar cuando alguien sale (por ejemplo, la venta a medio armar). */
  private readonly alSalir: (() => void)[] = [];
  cuandoSalga(f: () => void): void {
    this.alSalir.push(f);
  }

  puede(pantalla: string): boolean {
    const u = this.usuario();
    return !!u && PERMISOS[u].includes(pantalla);
  }

  /**
   * Para lo que decide el dueño (descuento, anular). Si está el dueño, sigue directo (clave = null).
   * Si está el cajero, pide la clave del dueño, la verifica la base y la pasa a la operación,
   * que la vuelve a verificar.
   */
  requerirDueno(motivo: string, ok: (claveDueno: string | null) => void): void {
    if (this.esDueno()) return ok(null);
    this.ui.pedirPin('dueno', 'Lo autoriza el dueño', `${motivo}. Pedile al dueño que escriba su clave.`, async (clave) => {
      const { data, error } = await this.sb.rpc('verificar_pin_dueno', { p_pin: clave });
      if (error) return mensajeError(error);
      if (!data) return 'Clave incorrecta, probá de nuevo';
      this.ui.cerrar();
      ok(clave);
      return null;
    });
  }

  async cambiarClave(quien: Rol, clave: string): Promise<void> {
    if (!/^\d{4}$/.test(clave)) throw new ErrorCaja('La clave tiene que ser de 4 números');
    await this.datos.ejecutar('cambiar_pin', { p_rol: quien, p_pin: clave }, false);
    const { data } = await this.sb.rpc('claves_de_fabrica');
    this.clavesDeFabrica.set(!!data);
  }
}
