import { Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { AvisoCard } from '../../components/aviso-card/aviso-card';
import { BotonGrande } from '../../components/boton-grande/boton-grande';
import { KpiCard } from '../../components/kpi-card/kpi-card';
import { Tutorial } from '../../components/tutorial/tutorial';
import { Aviso, PasoTutorial } from '../../core/models';
import { inicioDia } from '../../core/utils/fechas';
import { esc, pesos } from '../../core/utils/formatos';
import { DatosService } from '../../services/datos.service';
import { HistorialService } from '../../services/historial.service';
import { OperacionesService } from '../../services/operaciones.service';
import { PrimerosPasosService } from '../../services/primeros-pasos.service';
import { RelojService } from '../../services/reloj.service';
import { SesionService } from '../../services/sesion.service';

/** Lista de nombres para un aviso, sin que se haga eterna: "A, B, C y 12 más". */
function nombres(lista: string[], max = 5): string {
  const vistos = lista.slice(0, max).map(esc).join(', ');
  return `<b>${vistos}</b>${lista.length > max ? ` y ${lista.length - max} más` : ''}`;
}

const CLAVE_BORRADOS = 'casarecce-avisos-borrados';
function leerBorrados(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(CLAVE_BORRADOS) ?? '[]');
    return Array.isArray(v) ? v.map(String) : [];
  } catch {
    return [];
  }
}

/** Pantalla de inicio: botones grandes, números del día y avisos. */
@Component({
  selector: 'app-inicio',
  imports: [RouterLink, BotonGrande, KpiCard, AvisoCard, Tutorial],
  templateUrl: './inicio.html',
  styleUrl: './inicio.scss',
})
export class Inicio {
  protected readonly datos = inject(DatosService);
  private readonly reloj = inject(RelojService);
  private readonly historial = inject(HistorialService);
  private readonly router = inject(Router);
  protected readonly sesion = inject(SesionService);
  private readonly op = inject(OperacionesService);
  private readonly pasos = inject(PrimerosPasosService);

  /** Se muestran 2 avisos; el resto con "Ver más". */
  protected readonly verTodos = signal(false);

  protected readonly saludo = computed(() => {
    const h = this.reloj.ahora().getHours();
    return h < 12 ? 'Buen día' : h < 20 ? 'Buenas tardes' : 'Buenas noches';
  });
  protected readonly nombre = computed(() => this.sesion.nombre().replace('/a', ''));

  private readonly hoy = computed(() => {
    return this.datos.ventasDeHoy();
  });
  protected readonly vendidoHoy = computed(() => pesos(this.hoy().reduce((a, e) => a + e.total, 0)));
  protected readonly cantVentas = computed(() => `${this.hoy().length} ${this.hoy().length === 1 ? 'venta' : 'ventas'}`);
  private readonly efectivo = computed(() => {
    return this.datos.efectivoHoy();
  });
  protected readonly efectivoHoy = computed(() => pesos(this.efectivo()));
  protected readonly efectivoCajon = computed(() => pesos(this.datos.efectivoEnCajon()));

  protected readonly avisos = computed<Aviso[]>(() => {
    this.reloj.ahora();
    const d = this.datos;
    const A: Aviso[] = [];
    const dueno = this.sesion.esDueno();
    const k = d.hoy();
    const pocos = d.insumos().filter((i) => i.stock <= i.min);
    if (dueno && pocos.length)
      A.push({
        tipo: '',
        icono: 'alert',
        html: `Te queda poca mercadería: <b>${pocos
          .slice(0, 4)
          .map((i) => esc(i.nombre))
          .join(', ')}</b>${pocos.length > 4 ? ` y ${pocos.length - 4} más` : ''}.`,
        boton: { texto: 'Ver lista de compras', ruta: '/stock' },
      });
    if (dueno && !d.config().cargaLista)
      A.push({
        tipo: '',
        icono: 'info',
        html: `<b>Primeros pasos:</b> cargá tus productos, mercadería y recetas reales, y borrá los datos de ejemplo (${this.pasos.progreso()}).`,
        boton: { texto: 'Seguir', ruta: '/primeros-pasos' },
      });
    const vencidos = d.porVencer().filter((x) => x.dias < 0);
    const vencen = d.porVencer().filter((x) => x.dias >= 0);
    if (vencidos.length)
      A.push({
        tipo: 'rojo',
        icono: 'alert',
        html: `Ya vencieron: ${nombres(vencidos.map((x) => `${x.unidades} ${x.nombre}`))}. Sacalos de la venta.`,
        boton: dueno ? { texto: 'Dar de baja', ruta: '/stock' } : undefined,
      });
    if (vencen.length)
      A.push({
        tipo: '',
        icono: 'alert',
        html: `Por vencer: ${nombres(
          vencen.map((x) => `${x.unidades} ${x.nombre} (${x.dias === 0 ? 'hoy' : x.dias === 1 ? 'mañana' : `en ${x.dias} días`})`),
        )}. Conviene venderlos primero.`,
      });
    // Solo los que se venden (los que todavía no tienen precio no cuentan)
    const agot = d.productos().filter((p) => p.stock <= 0 && p.precio > 0);
    if (agot.length)
      A.push({
        tipo: 'rojo',
        icono: 'alert',
        html: `Agotado: ${nombres(agot.map((p) => p.nombre))}.`,
        boton: dueno ? { texto: 'Producir', ruta: '/produccion' } : undefined,
      });
    const pend = d.ventasPendientes();
    if (pend.length)
      A.push({
        tipo: '',
        icono: 'info',
        html: `<b>${pend.length}</b> ${pend.length === 1 ? 'cliente tiene' : 'clientes tienen'} saldo por cobrar: <b>${pesos(pend.reduce((a, e) => a + (e.saldo ?? 0), 0))}</b>.`,
        boton: { texto: 'Ver pendientes', ruta: '/caja', params: { vista: 'pendientes' } },
      });
    const bajos = d.recetasMargenBajo();
    if (dueno && bajos.length)
      A.push({
        tipo: '',
        icono: 'alert',
        html: `<b>${bajos.length}</b> ${bajos.length === 1 ? 'receta gana' : 'recetas ganan'} menos del ${d.config().margen}% que querés: <b>${bajos
          .slice(0, 3)
          .map((r) => esc(d.prod(r.prod)!.nombre))
          .join(', ')}</b>${bajos.length > 3 ? '…' : ''}.`,
        boton: { texto: 'Ver recetas', ruta: '/recetas' },
      });
    if (d.config().fondos[k] == null)
      A.push({
        tipo: '',
        icono: 'info',
        html: 'Todavía no cargaste el <b>fondo inicial</b> de la caja de hoy (el cambio con el que empezás).',
        boton: { texto: 'Cargar fondo', accion: () => this.op.cargarFondo() },
      });
    if (dueno && this.sesion.clavesDeFabrica())
      A.push({
        tipo: 'rojo',
        icono: 'lock',
        html: 'Todavía se usan las <b>claves de prueba</b> (1234 y 0000). Cambialas para que nadie más pueda entrar.',
        boton: { texto: 'Cambiar claves', ruta: '/mas' },
      });
    if (dueno && new Date().getHours() >= 19 && !d.config().arqueos[k])
      A.push({
        tipo: '',
        icono: 'info',
        html: 'Falta hacer el <b>arqueo</b> de hoy (contar el efectivo del cajón).',
        boton: { texto: 'Hacer arqueo', ruta: '/caja', params: { vista: 'arqueo' } },
      });
    return A;
  });
  /** Avisos que se borraron (se guardan en esta computadora; si el aviso cambia, vuelve a salir). */
  protected readonly borrados = signal<string[]>(leerBorrados());
  protected readonly pendientes = computed(() => this.avisos().filter((a) => !this.borrados().includes(a.html)));
  protected readonly avisosVisibles = computed(() => (this.verTodos() ? this.pendientes() : this.pendientes().slice(0, 2)));
  /** Cuántos de los avisos de ahora están borrados. */
  protected readonly nBorrados = computed(() => this.avisos().length - this.pendientes().length);

  protected borrarAviso(a: Aviso): void {
    // Solo se guardan los que siguen vigentes, así la lista no crece para siempre
    const vigentes = new Set(this.avisos().map((x) => x.html));
    this.guardarBorrados([...this.borrados().filter((h) => vigentes.has(h)), a.html]);
  }

  protected mostrarBorrados(): void {
    this.guardarBorrados([]);
  }

  private guardarBorrados(lista: string[]): void {
    this.borrados.set(lista);
    try {
      localStorage.setItem(CLAVE_BORRADOS, JSON.stringify(lista));
    } catch {
      /* sin almacenamiento: queda hasta recargar */
    }
  }

  /** Dueño: va al Historial de hoy. Cajero: a "Ventas de hoy" en la Caja. */
  protected verHoy(): void {
    if (this.sesion.esDueno()) {
      this.historial.ir('dia', inicioDia(new Date()));
      this.router.navigateByUrl('/historial');
    } else this.router.navigate(['/caja'], { queryParams: { vista: 'hoy' } });
  }

  protected get tutorial(): PasoTutorial[] {
    return this.sesion.esDueno() ? this.tutorialDueno : this.tutorialCajero;
  }
  private readonly tutorialCajero: PasoTutorial[] = [
    ['Los botones grandes', 'Cobrar abre la caja y “Ver cómo vengo hoy” muestra las ventas del día.'],
    ['Los números de hoy', 'Cuánto vendiste, cuánto efectivo cobraste y cuánto efectivo debería haber en el cajón.'],
    ['Cambiar de usuario', 'Abajo a la izquierda tocás tu nombre para salir o pasar al dueño.'],
  ];
  private readonly tutorialDueno: PasoTutorial[] = [
    ['Los botones grandes', 'Cobrar abre la caja, Producir arma una producción y “Ver cómo vengo hoy” muestra las ventas del día.'],
    ['Los números de hoy', 'Cuánto vendiste, cuánto efectivo cobraste y cuánto efectivo debería haber en el cajón.'],
    [
      'Los avisos',
      'Te dicen qué hacer: mercadería por acabarse, productos agotados, saldos por cobrar, recetas que ganan poco. Cada aviso tiene un botón que te lleva directo.',
    ],
    ['Cambiar de usuario', 'Abajo a la izquierda tocás tu nombre. El dueño ve todo; el cajero solo cobra.'],
  ];
}
