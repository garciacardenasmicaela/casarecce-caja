import { Component, computed, ElementRef, inject, viewChild } from '@angular/core';
import { Icono } from '../../../components/icono/icono';
import { fechaLarga } from '../../../core/utils/fechas';
import { cantTxt, imprimirElemento, pesos } from '../../../core/utils/formatos';
import { DatosService } from '../../../services/datos.service';
import { UiService } from '../../../services/ui.service';
import { Pesos } from '../../../shared/pesos/pesos';
import { Tramo, VerMas } from '../../../shared/ver-mas/ver-mas';

/** Lista de compras automática: lo que se está por acabar y cuánto conviene comprar. */
@Component({
  selector: 'app-lista-compras',
  imports: [VerMas, Icono, Pesos],
  templateUrl: './lista-compras.html',
  styleUrl: './lista-compras.scss',
})
export class ListaCompras {
  /** Se muestran de a 15. */
  protected readonly tramo = new Tramo(15);

  private readonly datos = inject(DatosService);
  private readonly ui = inject(UiService);
  private readonly tarjeta = viewChild<ElementRef<HTMLElement>>('tarjeta');
  protected readonly cantTxt = cantTxt;

  protected readonly lista = computed(() => {
    return this.datos.listaCompras();
  });
  protected readonly total = computed(() => this.lista().reduce((a, x) => a + x.costo, 0));

  private texto(): string {
    return (
      `Lista de compras Casarecce (${fechaLarga(new Date())})\n` +
      this.lista()
        .map((x) => `- ${x.i.nombre}: ${cantTxt(x.cant, x.i.unidad)}`)
        .join('\n') +
      `\nTotal estimado: ${pesos(this.total())}`
    );
  }
  protected copiar(): void {
    navigator.clipboard?.writeText(this.texto()).then(
      () => this.ui.avisar('Lista copiada'),
      () => this.ui.avisar('No pude copiar: probá con WhatsApp o Imprimir'),
    );
  }
  protected whatsapp(): void {
    window.open(`https://wa.me/?text=${encodeURIComponent(this.texto())}`, '_blank', 'noopener');
  }
  protected imprimir(): void {
    imprimirElemento(this.tarjeta()?.nativeElement ?? null);
  }
}
