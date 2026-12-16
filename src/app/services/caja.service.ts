import { Injectable, computed, inject, signal } from '@angular/core';
import { CalculoVenta, VentaEnCurso, calcularVenta, ventaIncompleta, ventaNueva, vuelto } from '../core/calculos';
import { EventoVenta, MEDIOS, MedioId, Producto, medio } from '../core/models';
import { redondear } from '../core/utils/dinero';
import { pesos } from '../core/utils/formatos';
import { ColaService } from './cola.service';
import { DatosService, ErrorCaja, esErrorDeRed } from './datos.service';
import { SesionService } from './sesion.service';

/** Un número de venta único, inventado en la caja (sirve aunque no haya internet). */
const nuevoId = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
      });

/** Resultado de cobrar. sinInternet = quedó guardada en la computadora y se manda sola. */
export interface VentaCobrada {
  id: string;
  ahora: number;
  saldo: number;
  creada: string;
  sinInternet?: boolean;
}

export type { CalculoVenta, VentaEnCurso } from '../core/calculos';

/** La venta que se está armando y el cobro. */
@Injectable({ providedIn: 'root' })
export class CajaService {
  private readonly datos = inject(DatosService);
  private readonly cola = inject(ColaService);

  constructor() {
    // Si alguien sale, la venta a medio armar no le queda al que entra después
    inject(SesionService).cuandoSalga(() => {
      this.vaciar();
      this.ultima = null;
    });
  }

  readonly venta = signal<VentaEnCurso>(ventaNueva());
  /** La última venta cobrada, por si se deshace (vuelve a quedar armada para corregirla). */
  private ultima: { id: string; venta: VentaEnCurso; sinInternet: boolean } | null = null;

  /** true mientras se manda la venta a la base. */
  readonly enviando = signal(false);

  /** Todas las cuentas de la venta (ver core/calculos.ts). */
  readonly calc = computed<CalculoVenta>(() => calcularVenta(this.venta(), (pid) => this.datos.prod(pid)?.precio ?? 0));

  /** Falta completar algo de "Pagar con dos medios" o "Dejar seña". */
  readonly invalida = computed(() => ventaIncompleta(this.venta(), this.calc()));

  readonly vuelto = computed(() => vuelto(this.venta().paga, this.calc()));

  readonly puedeCobrar = computed(() => {
    const v = this.vuelto();
    return this.venta().lineas.length > 0 && !this.invalida() && (v === null || v >= 0) && !this.enviando();
  });

  /** Cambia algo de la venta. */
  cambiar(parcial: Partial<VentaEnCurso>): void {
    this.venta.update((v) => ({ ...v, ...parcial }));
  }

  enVenta(pid: string): number {
    return this.venta().lineas.find((l) => l.pid === pid)?.cant ?? 0;
  }

  /** Suma uno. Devuelve un mensaje si no hay más stock. */
  agregar(p: Producto): string | null {
    const ya = this.enVenta(p.id);
    if (ya >= p.stock) return `Solo quedan ${p.stock} de ${p.nombre}`;
    this.venta.update((v) => ({
      ...v,
      lineas: ya ? v.lineas.map((l) => (l.pid === p.id ? { ...l, cant: l.cant + 1 } : l)) : [...v.lineas, { pid: p.id, cant: 1 }],
    }));
    return null;
  }

  quitar(pid: string): void {
    this.venta.update((v) => ({
      ...v,
      lineas: v.lineas.map((l) => (l.pid === pid ? { ...l, cant: l.cant - 1 } : l)).filter((l) => l.cant > 0),
    }));
  }

  /**
   * Cobrar un pedido de la web: se carga lo que pidió (lo reservado, más lo que no se pudo reservar).
   * Al cobrar, la base usa la reserva: el stock no se descuenta dos veces.
   */
  elegirPedido(id: string | null): void {
    const ped = id ? this.datos.pedidosWeb().find((x) => x.id === id) : undefined;
    if (!ped) {
      this.cambiar({ pedidoId: null });
      return;
    }
    const cant = new Map<string, number>();
    for (const r of ped.reserva) cant.set(r.producto_id, (cant.get(r.producto_id) ?? 0) + r.cantidad);
    // Lo que pidió y no se pudo reservar (o una web vieja que no mandaba el id): se busca por nombre
    for (const it of ped.items) {
      const pr = this.datos.productos().find((p) => p.nombre.trim().toLowerCase() === it.nombre.trim().toLowerCase());
      if (!pr) continue;
      const reservado = ped.reserva.filter((r) => r.producto_id === pr.id).reduce((s, r) => s + r.cantidad, 0);
      if (it.cantidad > reservado) cant.set(pr.id, (cant.get(pr.id) ?? 0) + it.cantidad - reservado);
    }
    this.cambiar({
      web: true,
      pedidoId: ped.id,
      lineas: [...cant].filter(([, n]) => n > 0).map(([pid, n]) => ({ pid, cant: n })),
    });
  }

  vaciar(): void {
    this.venta.set(ventaNueva());
  }

  setMedio(id: MedioId): void {
    const v = this.venta();
    this.cambiar({ medio: id, medio2: v.medio2 === id ? MEDIOS.find((m) => m.id !== id)!.id : v.medio2 });
  }

  alternarMixto(): void {
    const v = this.venta();
    const mixto = !v.mixto;
    this.cambiar({
      mixto,
      sena: mixto ? false : v.sena,
      medio2: mixto && v.medio2 === v.medio ? MEDIOS.find((m) => m.id !== v.medio)!.id : v.medio2,
    });
  }

  alternarSena(): void {
    const v = this.venta();
    this.cambiar({ sena: !v.sena, mixto: !v.sena ? false : v.mixto });
  }

  /** Detalle de los pagos: "Efectivo $ 15.000 + Tarjeta $ 5.500". */
  detallePagos(): string {
    return this.calc()
      .pagos.map((p) => `${medio(p.medio).nombre} ${pesos(p.monto)}`)
      .join(' + ');
  }

  /**
   * Manda la venta a la base. La base revisa el stock, vuelve a calcular precios, descuento,
   * recargo y pagos, descuenta el stock y guarda todo junto.
   * Si no hay internet, la venta se guarda en la computadora y se manda sola cuando vuelve.
   */
  async cobrar(): Promise<VentaCobrada> {
    const v = this.venta();
    const c = this.calc();
    const id = nuevoId();
    const p: Record<string, unknown> = {
      id,
      items: v.lineas.map((l) => ({ producto_id: l.pid, cantidad: l.cant })),
      medio: v.medio,
      origen: v.web ? 'web' : 'local',
      descuento_pct: v.desc,
    };
    if (v.desc && v.pinDueno) p['pin_dueno'] = v.pinDueno;
    if (v.web && v.pedidoId) p['pedido_id'] = v.pedidoId;
    if (v.mixto) p['mixto'] = { medio2: v.medio2, monto1: v.monto1 };
    else if (v.sena) p['sena'] = { cliente: v.cliente.trim(), abona: v.abona };
    this.enviando.set(true);
    try {
      // Si ya hay ventas esperando, esta va detrás (así llegan en orden)
      if (!this.cola.esperando().length) {
        let r: VentaCobrada | null = null;
        try {
          r = await this.datos.ejecutar<VentaCobrada>('registrar_venta', { p }, false);
        } catch (e) {
          if (!esErrorDeRed(e)) throw e;
        }
        if (r) {
          this.ultima = { id: r.id, venta: v, sinInternet: false };
          this.vaciar();
          // Si la venta ya entró pero falla al volver a leer, no se guarda de nuevo (se refresca después)
          await this.datos.cargar().catch(() => undefined);
          return { id: r.id, ahora: Number(r.ahora), saldo: Number(r.saldo), creada: String(r.creada) };
        }
      }
      // Sin internet: queda guardada en la computadora
      const ahora = new Date();
      const evento: EventoVenta = {
        tipo: 'venta',
        id,
        t: ahora.getTime(),
        user: this.datos.usuario() ?? undefined,
        origen: v.web ? 'web' : 'local',
        medio: c.pagos[0]?.medio ?? v.medio,
        desc: v.desc,
        sub: c.sub,
        total: c.total,
        pagos: c.pagos,
        saldo: c.saldo || undefined,
        cliente: c.saldo ? v.cliente.trim() : undefined,
        pendiente: true,
        items: v.lineas.map((l) => {
          const pr = this.datos.prod(l.pid);
          return {
            pid: l.pid,
            nombre: pr?.nombre,
            cant: l.cant,
            precio: redondear(pr?.precio ?? 0),
            costoU: this.datos.costoUnidad(this.datos.recetaDe(l.pid)),
          };
        }),
      };
      await this.cola.guardar(
        p,
        evento,
        v.lineas.map((l) => ({ pid: l.pid, cant: l.cant })),
      );
      this.ultima = { id, venta: v, sinInternet: true };
      this.vaciar();
      return { id, ahora: c.ahora, saldo: c.saldo, creada: ahora.toISOString(), sinInternet: true };
    } finally {
      this.enviando.set(false);
    }
  }

  /**
   * Deshace la última venta (hasta 60 segundos después de cobrarla, la misma persona).
   * La venta vuelve a quedar armada en la pantalla, por si hay que corregir algo y cobrar de nuevo.
   */
  async deshacer(id: string): Promise<void> {
    const u = this.ultima;
    if (!u || u.id !== id) throw new ErrorCaja('Esta venta ya no se puede deshacer: anulala desde "Ventas de hoy"');
    // Si era sin internet pero ya se mandó (volvió la conexión), se deshace en la base
    if (u.sinInternet && this.cola.lista().some((x) => x.id === id)) await this.cola.descartar(id);
    else await this.datos.ejecutar('deshacer_venta', { p_venta: id });
    this.ultima = null;
    if (!this.venta().lineas.length) this.venta.set({ ...u.venta, paga: null, pinDueno: null });
  }
}
