import { Component, computed, inject } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { PreferenciasService } from '../../services/preferencias.service';
import { SesionService } from '../../services/sesion.service';
import { Icono } from '../icono/icono';

interface ItemMenu {
  ruta: string;
  texto: string;
  icono: string;
}

/** Menú de la izquierda (en el celular pasa abajo, como barra de botones). */
@Component({
  selector: 'app-menu-lateral',
  imports: [RouterLink, RouterLinkActive, Icono],
  templateUrl: './menu-lateral.html',
  styleUrl: './menu-lateral.scss',
})
export class MenuLateral {
  protected readonly prefs = inject(PreferenciasService);

  protected readonly sesion = inject(SesionService);

  private readonly todos: ItemMenu[] = [
    { ruta: '/inicio', texto: 'Inicio', icono: 'inicio' },
    { ruta: '/caja', texto: 'Caja', icono: 'caja' },
    { ruta: '/stock', texto: 'Stock', icono: 'stock' },
    { ruta: '/recetas', texto: 'Recetas', icono: 'receta' },
    { ruta: '/produccion', texto: 'Producir', icono: 'prod' },
    { ruta: '/historial', texto: 'Historial', icono: 'lista' },
    { ruta: '/metricas', texto: 'Métricas', icono: 'hist' },
    { ruta: '/mas', texto: 'Más', icono: 'config' },
  ];
  /** El cajero solo ve Inicio y Caja. */
  protected readonly items = computed(() => this.todos.filter((i) => this.sesion.puede(i.ruta.slice(1))));
}
