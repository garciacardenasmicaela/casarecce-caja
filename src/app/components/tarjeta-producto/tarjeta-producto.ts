import { Component, computed, input, output } from '@angular/core';
import { Producto } from '../../core/models';
import { Icono } from '../icono/icono';
import { Pesos } from '../../shared/pesos/pesos';

/**
 * Tarjeta de un producto en la Caja, con − y + para cambiar la cantidad.
 * Si no queda stock, muestra el cartel SIN STOCK. Se usa sobre un <button class="prod">.
 */
@Component({
  selector: '[app-tarjeta-producto]',
  imports: [Pesos, Icono],
  templateUrl: './tarjeta-producto.html',
  styleUrl: './tarjeta-producto.scss',
  host: {
    type: 'button',
    '[class.sin]': 'agotada()',
    '[attr.aria-label]': "'Agregar ' + producto().nombre",
    '(click)': 'agregar.emit()',
  },
})
export class TarjetaProducto {
  readonly producto = input.required<Producto>();
  /** Cuántas unidades ya están en la venta. */
  readonly enVenta = input(0);
  /** Si algún producto tiene foto, todas las tarjetas muestran el lugar de la foto. */
  readonly conFotos = input(false);

  readonly agregar = output<void>();
  readonly quitar = output<void>();

  protected readonly libre = computed(() => this.producto().stock - this.enVenta());
  protected readonly agotada = computed(() => this.libre() <= 0);
  protected readonly textoStock = computed(() => {
    if (this.producto().stock <= 0) return 'Agotado';
    const l = this.libre();
    return l <= 3 ? `¡Quedan ${l}!` : `${l} disponibles`;
  });

  protected alQuitar(e: Event): void {
    e.stopPropagation(); // que no cuente también como "agregar"
    if (this.enVenta()) this.quitar.emit();
  }

  protected alAgregar(e: Event): void {
    e.stopPropagation();
    if (!this.agotada()) this.agregar.emit();
  }
}
