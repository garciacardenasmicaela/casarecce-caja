import { registerLocaleData } from '@angular/common';
import localeEsAr from '@angular/common/locales/es-AR';
import {
  ApplicationRef,
  EnvironmentInjector,
  LOCALE_ID,
  Provider,
  Type,
  createEnvironmentInjector,
  platformCore,
  provideZonelessChangeDetection,
  runInInjectionContext,
  ɵINJECTOR_SCOPE,
} from '@angular/core';
import { SupabaseService } from '../src/app/services/supabase.service';

registerLocaleData(localeEsAr);

// Los setInterval del código (reintentos de la cola, reloj) no deben mantener vivo el proceso de pruebas
const setIntervalOriginal = globalThis.setInterval;
globalThis.setInterval = ((...args: Parameters<typeof setInterval>) => {
  const t = setIntervalOriginal(...args) as unknown as { unref?: () => void };
  t.unref?.();
  return t;
}) as unknown as typeof setInterval;

export interface Resultado {
  data?: unknown;
  error?: unknown;
}
export interface Operacion {
  op: string;
  args: unknown[];
}

/** Una promesa con los métodos extra que encadena supabase-js (abortSignal). */
function respuesta(r: () => Resultado) {
  const p = Promise.resolve().then(() => ({ data: null, error: null, ...r() }));
  return Object.assign(p, { abortSignal: () => p });
}

/** Doble de prueba del cliente de Supabase: anota cada llamada y devuelve lo que el test programó. */
export class SupabaseFalso {
  readonly rpcs: { nombre: string; args: unknown }[] = [];
  readonly consultas: { tabla: string; operaciones: Operacion[] }[] = [];
  /** Respuesta de cada función (o una función que la calcula con los parámetros). */
  rpcRespuestas: Record<string, Resultado | ((args: Record<string, unknown>) => Resultado)> = {};
  /** Filas de cada tabla. */
  tablas: Record<string, unknown[] | ((ops: Operacion[]) => Resultado)> = {};

  readonly client = {
    rpc: (nombre: string, args: Record<string, unknown> = {}) => {
      this.rpcs.push({ nombre, args });
      const r = this.rpcRespuestas[nombre];
      return respuesta(() => (typeof r === 'function' ? r(args) : (r ?? {})));
    },
    from: (tabla: string): unknown => {
      const operaciones: Operacion[] = [];
      this.consultas.push({ tabla, operaciones });
      const cadena: Record<string, unknown> = {};
      for (const op of [
        'select',
        'order',
        'range',
        'limit',
        'is',
        'eq',
        'gte',
        'lt',
        'or',
        'update',
        'insert',
        'upsert',
        'maybeSingle',
        'single',
      ]) {
        cadena[op] = (...args: unknown[]) => {
          operaciones.push({ op, args });
          return cadena;
        };
      }
      cadena['then'] = (ok: (v: unknown) => unknown, fallo?: (e: unknown) => unknown) => {
        const t = this.tablas[tabla] ?? [];
        let r: Resultado;
        if (typeof t === 'function') r = t(operaciones);
        else {
          const desde = Number((operaciones.find((o) => o.op === 'range')?.args[0] as number) ?? 0);
          const uno = operaciones.some((o) => o.op === 'maybeSingle' || o.op === 'single');
          r = { data: uno ? (t[0] ?? null) : t.slice(desde, desde + 1000) };
        }
        return Promise.resolve({ data: null, error: null, ...r }).then(ok, fallo);
      };
      return cadena;
    },
    auth: {
      onAuthStateChange: () => ({
        data: {
          subscription: {
            unsubscribe() {
              /* nada */
            },
          },
        },
      }),
      getSession: async () => ({ data: { session: null } }),
    },
  };
}

export interface Entorno {
  inyector: EnvironmentInjector;
  supabase: SupabaseFalso;
  obtener<T>(clase: Type<T>): T;
  /** Ejecuta los effect() pendientes. */
  vaciarEfectos(): void;
}

/** Un inyector "raíz" nuevo por test, con Supabase falso (se puede agregar o pisar con `extra`). */
export function crearEntorno(extra: Provider[] = []): Entorno {
  const supabase = new SupabaseFalso();
  const inyector = createEnvironmentInjector(
    [
      provideZonelessChangeDetection(),
      { provide: ɵINJECTOR_SCOPE, useValue: 'root' },
      { provide: LOCALE_ID, useValue: 'es-AR' },
      { provide: SupabaseService, useValue: supabase },
      ...extra,
    ],
    platformCore().injector as EnvironmentInjector,
  );
  return {
    inyector,
    supabase,
    obtener: (clase) => inyector.get(clase),
    vaciarEfectos: () => inyector.get(ApplicationRef).tick(),
  };
}

export const crear = <T>(e: Entorno, fn: () => T): T => runInInjectionContext(e.inyector, fn);

/** Espera a que se resuelvan las promesas pendientes. */
export const esperar = () => new Promise<void>((r) => setTimeout(r, 0));
