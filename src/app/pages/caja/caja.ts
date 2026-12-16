import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { Tutorial } from '../../components/tutorial/tutorial';
import { PasoTutorial } from '../../core/models';
import { DatosService } from '../../services/datos.service';
import { SesionService } from '../../services/sesion.service';
import { Arqueo } from './arqueo/arqueo';
import { Pendientes } from './pendientes/pendientes';
import { Cobrar } from './cobrar/cobrar';
import { VentasHoy } from './ventas-hoy/ventas-hoy';

type Pestana = 'cobrar' | 'hoy' | 'pendientes' | 'arqueo';

const TUTORIALES: Record<Pestana, [string, PasoTutorial[]]> = {
  cobrar: [
    'Cómo se cobra una venta',
    [
      [
        '1 · Tocá lo que lleva',
        'Tocá cada producto una vez por unidad, o usá el − y el + de la tarjeta. Si no lo ves, escribí el nombre arriba o elegí el tipo.',
      ],
      ['2 · Revisá la venta', 'A la derecha ves lo que lleva. Con − y + cambiás la cantidad. “Empezar de nuevo” borra todo.'],
      ['3 · ¿Cómo paga?', 'Efectivo, transferencia y Mercado Pago valen lo mismo. Con tarjeta se suma el 10%.'],
      ['Si paga en efectivo', 'Escribí con cuánto paga o tocá el billete: el sistema muestra el VUELTO en grande.'],
      [
        'Pedidos de la web',
        'Si es un pedido de la web, tocá “Es un pedido de la web” y elegí cuál: se carga lo que pidió y se usa el stock que tenía reservado.',
      ],
      ['COBRAR', 'Tocá el botón rojo grande. Después podés imprimir el ticket o mandarlo por WhatsApp.'],
      ['Otras formas de cobrar', 'Pagar con dos medios, dejar seña o descuento (lo decide el dueño).'],
      ['Más opciones', 'Abajo de los productos: anular la última venta, pantalla completa y fondo inicial.'],
    ],
  ],
  hoy: [
    'Cómo leer las ventas de hoy',
    [
      ['Vendido hoy', 'El cuadro oscuro es el total de plata que entró hoy, sumando todas las ventas.'],
      ['Por medio de pago', 'Los cuadros blancos separan lo cobrado en efectivo, transferencia, QR y tarjeta.'],
      ['Una por una', 'Cada venta tiene su hora. “Ticket” la imprime o la manda por WhatsApp; “Anular” la deshace si hubo un error.'],
      ['Cierre automático', 'A las 00:00 la caja se cierra sola y empieza un día nuevo en cero. Arriba ves el cierre de ayer.'],
    ],
  ],
  pendientes: [
    'Cómo usar los pendientes',
    [
      ['Qué son', 'Ventas en las que el cliente dejó una seña y falta el resto.'],
      ['Cobrar saldo', 'Tocá “Cobrar saldo”, elegí cómo paga y confirmá. Si paga con tarjeta se suma el recargo.'],
      ['Anular', 'Si el cliente no vuelve, “Anular” devuelve los productos al stock (hay que devolver la seña aparte).'],
    ],
  ],
  arqueo: [
    'Cómo hacer el arqueo de caja',
    [
      ['Fondo inicial', 'Es el cambio con el que empezó el día. Se carga una vez por día.'],
      ['Contá los billetes', 'Escribí cuántos billetes hay de cada tipo y las monedas. El sistema suma.'],
      [
        'Mirá la diferencia',
        'Compara lo que contaste con lo que debería haber (fondo + efectivo cobrado). Verde: coincide. Amarillo: sobra. Rojo: falta.',
      ],
      ['Guardar', 'Queda guardado con la hora y aparece en el cierre del día.'],
    ],
  ],
};

/** Pantalla Caja: pestañas Cobrar, Ventas de hoy, Pendientes y Arqueo. */
@Component({
  selector: 'app-caja',
  imports: [Cobrar, VentasHoy, Pendientes, Arqueo, Tutorial],
  templateUrl: './caja.html',
  styleUrl: './caja.scss',
})
export class Caja {
  private readonly datos = inject(DatosService);
  private readonly sesion = inject(SesionService);

  /** Viene de la dirección: /caja?vista=hoy abre "Ventas de hoy". */
  readonly vista = input<string>();
  protected readonly pestana = signal<Pestana>('cobrar');

  protected readonly pestanas = computed<[Pestana, string][]>(() => {
    const n = this.datos.ventasDeHoy().length;
    const p = this.datos.ventasPendientes().length;
    const tabs: [Pestana, string][] = [
      ['cobrar', 'Cobrar'],
      ['hoy', `Ventas de hoy${n ? ` (${n})` : ''}`],
      ['pendientes', `Pendientes${p ? ` (${p})` : ''}`],
    ];
    if (this.sesion.esDueno()) tabs.push(['arqueo', 'Arqueo']);
    return tabs;
  });
  protected readonly tutorial = computed(() => TUTORIALES[this.pestana()]);

  constructor() {
    effect(() => {
      const v = this.vista();
      if (v && v in TUTORIALES && (v !== 'arqueo' || this.sesion.esDueno())) this.pestana.set(v as Pestana);
    });
  }
}
