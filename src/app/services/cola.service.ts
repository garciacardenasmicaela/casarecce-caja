import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { EventoVenta } from '../core/models';
import { DatosService, MENSAJES, VentaLocal, esErrorDeRed } from './datos.service';
import { SupabaseService } from './supabase.service';

/** Una venta guardada en la computadora porque no había internet. */
export interface VentaEnCola extends VentaLocal {
  id: string;
  /** Lo que se le manda a registrar_venta. */
  p: Record<string, unknown>;
  creada: string;
  intentos: number;
  /** Si la base la rechazó (no por falta de internet), el motivo. */
  error?: string;
}

const BASE = 'casarecce-caja';
const TABLA = 'ventas-sin-enviar';
const CADA_MS = 30_000;

/** Abre (o crea) la base local del navegador. */
function abrir(): Promise<IDBDatabase> {
  return new Promise((ok, mal) => {
    const r = indexedDB.open(BASE, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(TABLA, { keyPath: 'id' });
    r.onsuccess = () => ok(r.result);
    r.onerror = () => mal(r.error);
  });
}

function pedir<T>(modo: IDBTransactionMode, hacer: (t: IDBObjectStore) => IDBRequest): Promise<T> {
  return abrir().then(
    (db) =>
      new Promise<T>((ok, mal) => {
        const tx = db.transaction(TABLA, modo);
        const r = hacer(tx.objectStore(TABLA));
        tx.oncomplete = () => {
          ok(r.result as T);
          db.close();
        };
        tx.onerror = () => {
          mal(tx.error);
          db.close();
        };
      }),
  );
}

/**
 * Ventas sin internet. Si se corta la conexión, la venta se guarda en la computadora
 * (IndexedDB, no se borra al cerrar el navegador) y se manda sola cuando vuelve internet.
 * Cada venta lleva su propio número (id): si llega dos veces, la base la guarda una sola vez.
 */
@Injectable({ providedIn: 'root' })
export class ColaService {
  private readonly sb = inject(SupabaseService).client;
  private readonly datos = inject(DatosService);

  readonly lista = signal<VentaEnCola[]>([]);
  readonly enLinea = signal(typeof navigator === 'undefined' ? true : navigator.onLine);
  readonly enviando = signal(false);

  /** Ventas que esperan internet. */
  readonly esperando = computed(() => this.lista().filter((v) => !v.error));
  /** Ventas que la base rechazó al mandarlas: hay que revisarlas a mano. */
  readonly rechazadas = computed(() => this.lista().filter((v) => !!v.error));

  constructor() {
    if (typeof window === 'undefined' || typeof indexedDB === 'undefined') return;
    window.addEventListener('online', () => {
      this.enLinea.set(true);
      this.probar();
    });
    window.addEventListener('offline', () => this.enLinea.set(false));
    setInterval(() => this.probar(), CADA_MS);
    this.leer().then(() => this.probar());
    // Apenas hay alguien adentro (después de poner la clave), se intenta mandar lo pendiente.
    effect(() => {
      if (this.datos.usuario()) untracked(() => this.probar());
    });
  }

  /** Para los reintentos automáticos: si algo falla, se vuelve a probar en el próximo. */
  probar(): void {
    this.enviar().catch(() => this.enviando.set(false));
  }

  private async leer(): Promise<void> {
    const todas = await pedir<VentaEnCola[]>('readonly', (t) => t.getAll()).catch(() => [] as VentaEnCola[]);
    todas.sort((a, b) => a.creada.localeCompare(b.creada));
    this.publicar(todas);
  }

  private publicar(lista: VentaEnCola[]): void {
    this.lista.set(lista);
    // Las rechazadas no descuentan stock en pantalla (la base no las tomó)
    this.datos.setLocales(lista.filter((v) => !v.error));
  }

  /** Guarda una venta para mandarla después. */
  async guardar(p: Record<string, unknown>, evento: EventoVenta, items: { pid: string; cant: number }[]): Promise<void> {
    const v: VentaEnCola = { id: String(p['id']), p, creada: new Date(evento.t).toISOString(), intentos: 0, evento, items };
    await pedir('readwrite', (t) => t.put(v));
    this.publicar([...this.lista(), v]);
  }

  /** Borra una venta rechazada (después de anotarla a mano). */
  async descartar(id: string): Promise<void> {
    await pedir('readwrite', (t) => t.delete(id));
    this.publicar(this.lista().filter((v) => v.id !== id));
  }

  /** Manda a la base, en orden, las ventas que esperan. */
  async enviar(): Promise<void> {
    if (this.enviando() || !this.esperando().length || !this.datos.usuario()) return;
    this.enviando.set(true);
    let mandadas = 0;
    try {
      for (const v of this.esperando()) {
        const { data, error } = await this.sb
          .rpc('registrar_venta', { p: { ...v.p, sin_conexion: true, creada: v.creada } })
          .abortSignal(AbortSignal.timeout(15_000));
        if (error) {
          // Sin internet o sin permiso (se venció la sesión): se reintenta más tarde
          if (esErrorDeRed(error)) this.enLinea.set(false);
          break;
        }
        this.enLinea.set(true);
        const r = data as { ok?: boolean; motivo?: string } | null;
        if (r?.ok === false) {
          const rechazada: VentaEnCola = { ...v, intentos: v.intentos + 1, error: MENSAJES[r.motivo ?? ''] ?? 'La base no la aceptó' };
          await pedir('readwrite', (t) => t.put(rechazada));
          this.publicar(this.lista().map((x) => (x.id === v.id ? rechazada : x)));
          continue;
        }
        await pedir('readwrite', (t) => t.delete(v.id));
        this.lista.update((l) => l.filter((x) => x.id !== v.id));
        mandadas++;
      }
    } finally {
      this.publicar(this.lista());
      this.enviando.set(false);
      if (mandadas) await this.datos.cargar().catch(() => undefined);
    }
  }
}
