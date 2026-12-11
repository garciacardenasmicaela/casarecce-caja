import { Component, computed, DestroyRef, effect, ElementRef, HostListener, inject, signal, viewChild } from '@angular/core';
import { EstadoVacio } from '../../../components/estado-vacio/estado-vacio';
import { Icono } from '../../../components/icono/icono';
import { TarjetaProducto } from '../../../components/tarjeta-producto/tarjeta-producto';
import { TituloPaso } from '../../../components/titulo-paso/titulo-paso';
import { VentaActual } from '../../../components/venta-actual/venta-actual';
import { CATEGORIAS, Categoria, Producto } from '../../../core/models';
import { CajaService } from '../../../services/caja.service';
import { CatalogoService } from '../../../services/catalogo.service';
import { DatosService } from '../../../services/datos.service';
import { OperacionesService } from '../../../services/operaciones.service';
import { PreferenciasService } from '../../../services/preferencias.service';
import { UiService } from '../../../services/ui.service';
import { ChipFondo } from '../chip-fondo/chip-fondo';
import { Pesos } from '../../../shared/pesos/pesos';
import { Tramo, VerMas } from '../../../shared/ver-mas/ver-mas';

/** Pestaña "Cobrar": productos a la izquierda (paso 1) y la venta a la derecha (pasos 2 y 3). */
@Component({
  selector: 'app-cobrar',
  imports: [TarjetaProducto, VentaActual, TituloPaso, EstadoVacio, Icono, ChipFondo, Pesos, VerMas],
  templateUrl: './cobrar.html',
  styleUrl: './cobrar.scss',
})
export class Cobrar {
  protected readonly catalogo = inject(CatalogoService);
  protected readonly caja = inject(CajaService);
  protected readonly prefs = inject(PreferenciasService);
  protected readonly op = inject(OperacionesService);
  private readonly datos = inject(DatosService);
  private readonly ui = inject(UiService);
  private readonly buscador = viewChild<ElementRef<HTMLInputElement>>('q');
  private readonly ventaEl = viewChild('venta', { read: ElementRef<HTMLElement> });

  /** En pantallas chicas la venta queda abajo de los productos: barra para ir directo a cobrar. */
  protected readonly ventaVisible = signal(true);
  protected readonly cantidad = computed(() => this.caja.venta().lineas.reduce((s, l) => s + l.cant, 0));

  constructor() {
    const destruir = inject(DestroyRef);
    effect(() => {
      const el = this.ventaEl()?.nativeElement;
      if (!el || typeof IntersectionObserver === 'undefined') return;
      const obs = new IntersectionObserver(([e]) => this.ventaVisible.set(e.isIntersecting), { threshold: 0.15 });
      obs.observe(el);
      destruir.onDestroy(() => obs.disconnect());
    });
  }

  protected irAVenta(): void {
    this.ventaEl()?.nativeElement.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  protected readonly busqueda = signal('');
  protected readonly categoria = signal<Categoria | 'all'>('all');
  /** Con muchos productos la grilla se ve de a 24; al buscar o cambiar de categoría vuelve a la primera tanda. */
  protected readonly tramoProd = new Tramo(24);
  private readonly _reiniciarTramo = effect(() => {
    this.busqueda();
    this.categoria();
    this.tramoProd.reiniciar();
  });

  protected readonly sinFondo = computed(() => {
    return this.datos.config().fondos[this.datos.hoy()] == null;
  });
  protected readonly ultima = computed(() => {
    return this.datos.ventasDeHoy().at(-1) ?? null;
  });

  protected readonly categorias = computed(() => {
    const ps = this.catalogo.productos();
    const lista: [Categoria | 'all', string][] = [['all', 'Todos'], ...(Object.entries(CATEGORIAS) as [Categoria, string][])];
    return lista.map(([id, nombre]) => ({ id, nombre, cant: id === 'all' ? ps.length : ps.filter((p) => p.categoria === id).length }));
  });

  protected readonly lista = computed(() => {
    const palabras = this.busqueda().trim().toLowerCase().split(/\s+/).filter(Boolean);
    const cat = this.categoria();
    return this.catalogo
      .productos()
      .filter(
        (p) =>
          (cat === 'all' || p.categoria === cat) &&
          palabras.every((w) => `${p.nombre} ${CATEGORIAS[p.categoria]}`.toLowerCase().includes(w)),
      );
  });

  protected readonly hayFotos = computed(() => this.catalogo.productos().some((p) => p.foto));

  protected agregar(p: Producto): void {
    const error = this.caja.agregar(p);
    if (error) this.ui.avisar(error);
  }

  /** Atajos: "/" busca, Enter agrega si hay un solo resultado. */
  @HostListener('document:keydown', ['$event'])
  protected teclas(e: KeyboardEvent): void {
    if (this.ui.ventana()) return;
    const enCampo = ['INPUT', 'SELECT', 'TEXTAREA'].includes((e.target as HTMLElement).tagName);
    if (e.key === '/' && !enCampo) {
      e.preventDefault();
      this.buscador()?.nativeElement.focus();
    } else if (e.key === 'Enter' && (e.target as HTMLElement).id === 'q') {
      const disponibles = this.lista().filter((p) => p.stock > this.caja.enVenta(p.id));
      if (disponibles.length === 1) {
        this.agregar(disponibles[0]);
        this.busqueda.set('');
      }
    }
  }
}
