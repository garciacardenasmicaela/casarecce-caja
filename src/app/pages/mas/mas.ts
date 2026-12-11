import { Component, ElementRef, OnInit, computed, effect, inject, signal, untracked } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { ErrorCampo } from '../../components/error-campo/error-campo';
import { numero, obligatorio, revisar } from '../../core/utils/validadores';
import { EstadoVacio } from '../../components/estado-vacio/estado-vacio';
import { Icono } from '../../components/icono/icono';
import { Tutorial } from '../../components/tutorial/tutorial';
import { Accion, CategoriaLog, PasoTutorial, ROLES, Rol } from '../../core/models';
import { diaMes, horaMinutos } from '../../core/utils/fechas';
import { descargar, num } from '../../core/utils/formatos';
import { DatosService } from '../../services/datos.service';
import { SesionService } from '../../services/sesion.service';
import { UiService } from '../../services/ui.service';
import { PrimerosPasosService } from '../../services/primeros-pasos.service';
import { Tramo, VerMas } from '../../shared/ver-mas/ver-mas';

interface EstadoWhatsapp {
  numero: string | null;
  activo: boolean;
  tiene_clave: boolean;
  ultimo_envio: string | null;
  estado: string | null;
}

/** Más: registro de acciones, claves, ganancia mínima y copia de seguridad. */
@Component({
  selector: 'app-mas',
  imports: [ReactiveFormsModule, RouterLink, DatePipe, ErrorCampo, Icono, Tutorial, EstadoVacio, VerMas],
  templateUrl: './mas.html',
  styleUrl: './mas.scss',
})
export class Mas implements OnInit {
  protected readonly datos = inject(DatosService);
  protected readonly ui = inject(UiService);
  private readonly sesion = inject(SesionService);

  protected readonly categorias: [CategoriaLog | 'todo', string][] = [
    ['todo', 'Todo'],
    ['venta', 'Ventas'],
    ['anula', 'Anulaciones'],
    ['precio', 'Precios'],
    ['stock', 'Stock'],
    ['acceso', 'Accesos'],
  ];
  protected readonly filtro = signal<CategoriaLog | 'todo'>('todo');
  /** El registro crece todos los días: se ve de a 15. */
  protected readonly tramoLog = new Tramo(15);
  protected readonly lista = computed(() => {
    const f = this.filtro();
    return [...this.datos.log()].reverse().filter((l) => f === 'todo' || l.cat === f);
  });

  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly fClave = new FormGroup({
    quien: new FormControl<Rol>('dueno', { nonNullable: true }),
    clave: new FormControl('', {
      nonNullable: true,
      validators: [obligatorio('Poné la clave nueva'), (c) => (/^\d{4}$/.test(c.value) ? null : { clave: 'Tienen que ser 4 números' })],
    }),
  });
  protected readonly guia = inject(PrimerosPasosService);

  // ---- Resumen diario por WhatsApp ----
  protected readonly wa = signal<EstadoWhatsapp | null>(null);
  protected readonly fWa = new FormGroup({
    numero: new FormControl('', {
      nonNullable: true,
      validators: [
        obligatorio('Poné el número de WhatsApp'),
        (c) => (/^\D*(\d\D*){10,13}$/.test(c.value) ? null : { numero: 'Poné el número con característica, ej: 381 210 2630' }),
      ],
    }),
    apikey: new FormControl('', { nonNullable: true }),
    activo: new FormControl(true, { nonNullable: true }),
  });

  ngOnInit(): void {
    this.leerWhatsapp();
  }

  private async leerWhatsapp(): Promise<void> {
    try {
      const w = await this.datos.ejecutar<EstadoWhatsapp>('whatsapp_config', {}, false);
      this.wa.set(w);
      if (w.numero) this.fWa.patchValue({ numero: w.numero.replace(/^549/, ''), activo: w.activo });
    } catch {
      this.wa.set(null);
    }
  }

  protected guardarWhatsapp(): void {
    if (!revisar(this.fWa, this.el.nativeElement.querySelector<HTMLElement>('#form-wa'))) return;
    const v = this.fWa.getRawValue();
    if (!v.apikey.trim() && !this.wa()?.tiene_clave) {
      this.fWa.controls.apikey.setErrors({ falta: 'Poné la clave que te mandó CallMeBot por WhatsApp' });
      this.fWa.controls.apikey.markAsTouched();
      return;
    }
    this.ui.intentar(
      async () => {
        await this.datos.ejecutar('guardar_whatsapp', { p_numero: v.numero, p_apikey: v.apikey, p_activo: v.activo }, false);
        this.fWa.controls.apikey.reset('');
        await this.leerWhatsapp();
      },
      v.activo ? 'Listo: todas las noches a las 21:00 llega el resumen' : 'Guardado (el resumen está apagado)',
      false,
    );
  }

  protected probarWhatsapp(): void {
    this.ui.intentar(
      async () => {
        await this.datos.ejecutar('enviar_resumen_whatsapp', { p_prueba: true }, false);
        setTimeout(() => this.leerWhatsapp(), 4000);
      },
      'Se mandó un resumen de prueba. Fijate el WhatsApp en un minuto',
      false,
    );
  }

  protected readonly fMargen = new FormGroup({
    margen: new FormControl(String(this.datos.config().margen), {
      nonNullable: true,
      validators: [
        obligatorio('Poné un porcentaje'),
        numero({ min: 1, max: 90, entero: true, mensaje: 'Poné un número entero entre 1 y 90' }),
      ],
    }),
  });

  constructor() {
    // Si se entra directo a esta pantalla, el margen llega después de leer la base
    effect(() => {
      const m = this.datos.config().margen;
      if (untracked(() => this.fMargen.pristine)) this.fMargen.controls.margen.setValue(String(m), { emitEvent: false });
    });
  }

  protected cuando(l: Accion): string {
    return `${diaMes(l.t)} ${horaMinutos(l.t)}`;
  }
  protected quien(l: Accion): string {
    return l.user === 'sistema' ? 'Sistema' : ROLES[l.user];
  }
  protected filtrar(f: CategoriaLog | 'todo'): void {
    this.filtro.set(f);
    this.tramoLog.reiniciar();
  }

  protected guardarClave(): void {
    if (!revisar(this.fClave, this.el.nativeElement.querySelector<HTMLElement>('#form-clave'))) return;
    const { quien, clave } = this.fClave.getRawValue();
    this.ui.intentar(
      async () => {
        await this.sesion.cambiarClave(quien, clave);
        this.fClave.controls.clave.reset('');
      },
      'Clave cambiada',
      false,
    );
  }

  protected guardarMargen(): void {
    if (!revisar(this.fMargen, this.el.nativeElement.querySelector<HTMLElement>('#form-margen'))) return;
    const m = num(this.fMargen.getRawValue().margen);
    this.ui.intentar(
      async () => {
        await this.datos.escribir((sb) =>
          sb
            .from('caja_config')
            .update({ margen: Math.round(m) })
            .eq('id', 1),
        );
        this.datos.reg('Cambió la ganancia mínima', `${Math.round(m)}%`, 'precio');
      },
      'Guardado',
      false,
    );
  }

  /** Descarga la última copia completa que hizo la base (se hace sola todas las noches). */
  protected copia(): void {
    this.ui.intentar(
      async () => {
        const c = await this.datos.ultimaCopia();
        descargar(`casarecce-copia-${c.dia}.json`, JSON.stringify(c.datos), 'application/json');
        this.datos.reg('Descargó una copia de seguridad', c.dia, 'otro');
      },
      'Se descargó la copia de seguridad',
      false,
    );
  }

  protected readonly tutorial: PasoTutorial[] = [
    [
      'Registro de acciones',
      'Muestra quién hizo cada cosa y a qué hora: ventas, anulaciones, cambios de precio, ajustes de stock y accesos.',
    ],
    ['Claves', 'Cambiá la clave del dueño y del cajero. El cajero no ve costos, recetas ni historial.'],
    ['Ganancia mínima', 'Fijá cuánto querés ganar como mínimo: las recetas que ganan menos se marcan.'],
    ['Copia de seguridad', 'Los datos están en la base de Casarecce, que guarda copias sola. Igual podés descargar un archivo con todo.'],
  ];
}
