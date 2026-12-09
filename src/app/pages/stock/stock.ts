import { Component, computed, inject, signal } from '@angular/core';
import { Icono } from '../../components/icono/icono';
import { Tutorial } from '../../components/tutorial/tutorial';
import { FormBaja } from '../../components/ventanas/form-baja/form-baja';
import { FormCompra } from '../../components/ventanas/form-compra/form-compra';
import { FormInsumo } from '../../components/ventanas/form-insumo/form-insumo';
import { FormProducto } from '../../components/ventanas/form-producto/form-producto';
import { FormSumarProducto } from '../../components/ventanas/form-sumar-producto/form-sumar-producto';
import { CATEGORIAS, Insumo, PasoTutorial, Producto } from '../../core/models';
import { cantTxt, esc, plural } from '../../core/utils/formatos';
import { CajaService } from '../../services/caja.service';
import { DatosService } from '../../services/datos.service';
import { UiService } from '../../services/ui.service';
import { ListaCompras } from './lista-compras/lista-compras';
import { Pesos } from '../../shared/pesos/pesos';
import { Tramo, VerMas } from '../../shared/ver-mas/ver-mas';

type PestanaStock = 'insumos' | 'productos';

/** Stock: mercadería (para cocinar) y productos (para vender). */
@Component({
  selector: 'app-stock',
  imports: [VerMas, Icono, Tutorial, Pesos, ListaCompras],
  templateUrl: './stock.html',
  styleUrl: './stock.scss',
})
export class Stock {
  /** Se muestran de a 20. */
  protected readonly tramoIns = new Tramo(20);
  /** Se muestran de a 20. */
  protected readonly tramoProd = new Tramo(20);

  protected readonly datos = inject(DatosService);
  private readonly ui = inject(UiService);
  private readonly caja = inject(CajaService);

  protected readonly pestana = signal<PestanaStock>('insumos');
  protected readonly busqueda = signal('');
  protected readonly cantTxt = cantTxt;
  protected readonly plural = plural;
  protected readonly categorias = CATEGORIAS;

  protected readonly insumos = computed(() => {
    const q = this.busqueda().trim().toLowerCase();
    return this.datos
      .insumos()
      .filter((i) => !q || i.nombre.toLowerCase().includes(q))
      .map((i) => {
        const [k, t] = i.stock <= 0 ? ['no', 'Sin stock'] : i.stock <= i.min ? ['poco', 'Poco stock'] : ['ok', 'Bien'];
        const prep = !!this.datos.recetaDeInsumo(i.id);
        // Las preparaciones propias muestran el costo según su receta
        return {
          i,
          k,
          t,
          prep,
          costo: prep ? this.datos.costoInsumo(i.id) : i.costo,
          pct: Math.min(100, (i.stock / Math.max(i.min * 3, 0.0001)) * 100),
        };
      });
  });

  protected readonly hayFotos = computed(() => {
    return this.datos.productos().some((p) => p.foto);
  });
  protected readonly productos = computed(() => {
    const q = this.busqueda().trim().toLowerCase();
    return this.datos
      .productos()
      .filter((p) => !q || p.nombre.toLowerCase().includes(q))
      .map((p) => {
        const [k, t] = p.stock <= 0 ? ['no', 'Agotado'] : p.stock <= 4 ? ['poco', 'Quedan pocos'] : ['ok', 'Bien'];
        const r = this.datos.recetaDe(p.id);
        return { p, k, t, cu: r ? this.datos.costoUnidad(r) : null };
      });
  });

  protected cambiarPestana(p: PestanaStock): void {
    this.pestana.set(p);
    this.buscar('');
  }

  protected buscar(texto: string): void {
    this.busqueda.set(texto);
    this.tramoIns.reiniciar();
    this.tramoProd.reiniciar();
  }

  // ---- Mercadería ----
  protected nuevoInsumo(): void {
    this.ui.abrir(FormInsumo, { insumo: null });
  }
  protected editarInsumo(i: Insumo): void {
    this.ui.abrir(FormInsumo, { insumo: i });
  }
  protected compra(i: Insumo): void {
    this.ui.abrir(FormCompra, { insumo: i });
  }
  protected quitarInsumo(i: Insumo): void {
    const usa = this.datos.recetas().filter((r) => r.ing.some(([x]) => x === i.id));
    if (usa.length) {
      return this.ui.confirmar({
        titulo: 'No se puede quitar',
        html: `<b>${esc(i.nombre)}</b> se usa en ${usa.length} receta${usa.length > 1 ? 's' : ''} (${usa.map((r) => esc(this.datos.prod(r.prod)?.nombre ?? this.datos.ins(r.ins)?.nombre ?? '')).join(', ')}).<br>Primero sacala de esas recetas.`,
        si: 'Entendido',
        accion: () => undefined,
      });
    }
    this.ui.confirmar({
      titulo: `¿Quitar ${i.nombre}?`,
      html: 'Se borra de la mercadería. No se puede deshacer.',
      si: 'Sí, quitar',
      peligro: true,
      accion: () =>
        this.ui.intentar(async () => {
          await this.datos.escribir((sb) => sb.from('insumos').delete().eq('id', i.id));
          this.datos.reg('Quitó mercadería', i.nombre, 'stock');
        }, 'Mercadería quitada'),
    });
  }

  // ---- Productos ----
  protected nuevoProducto(): void {
    this.ui.abrir(FormProducto, { producto: null });
  }
  protected editarProducto(p: Producto): void {
    this.ui.abrir(FormProducto, { producto: p });
  }
  protected sumar(p: Producto): void {
    this.ui.abrir(FormSumarProducto, { producto: p });
  }
  protected baja(p: Producto): void {
    this.ui.abrir(FormBaja, { producto: p });
  }
  protected quitarProducto(p: Producto): void {
    this.ui.confirmar({
      titulo: `¿Quitar ${p.nombre}?`,
      html: 'Se borra el producto y su receta, <b>también de la web</b>. El historial de ventas se conserva. No se puede deshacer.',
      si: 'Sí, quitar',
      peligro: true,
      accion: () =>
        this.ui.intentar(async () => {
          await this.datos.escribir((sb) => sb.from('productos').delete().eq('id', p.id));
          this.datos.reg('Quitó un producto', p.nombre, 'stock');
          while (this.caja.enVenta(p.id)) this.caja.quitar(p.id);
        }, 'Producto quitado'),
    });
  }

  protected readonly tutorialInsumos: PasoTutorial[] = [
    ['Mirá cuánto hay', 'Cada fila muestra la cantidad y una barra: verde = bien, amarillo = queda poco, rojo = sin stock.'],
    [
      'Lista de compras',
      'Arriba aparece sola con lo que se está por acabar y cuánto conviene comprar. Se copia, se manda por WhatsApp o se imprime.',
    ],
    [
      'Cuando comprás',
      'Tocá “Cargar compra”: cuánto compraste y cuánto pagaste. Si subió el precio, el sistema te avisa qué recetas dejaron de ganar bien.',
    ],
    ['Mercadería nueva', 'Con “Agregar mercadería” sumás un ingrediente que no estaba.'],
    ['Corregir o quitar', 'El lápiz edita. El tacho quita (no deja si se usa en una receta).'],
  ];
  protected readonly tutorialProductos: PasoTutorial[] = [
    ['Mirá cuántos hay', 'Cada fila muestra los productos listos para vender y su estado.'],
    [
      'Los mismos de la web',
      'Son los mismos productos que muestra la web: si cambiás el precio o el stock acá, cambia allá. La foto se carga desde el panel de la web.',
    ],
    ['Agregar stock', 'Si apareció stock sin pasar por Producir, usá “Agregar stock”.'],
    ['Dar de baja', 'Si algo se venció o se rompió, “Dar de baja”: se resta del stock y se anota como pérdida con su costo.'],
    ['Producto nuevo', '“Agregar producto” lo crea. Después cargale su receta.'],
  ];
}
