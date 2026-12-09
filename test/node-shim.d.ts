// Tipos mínimos de node:test y node:assert (el proyecto no instala @types/node).
declare module 'node:test' {
  type Fn = () => void | Promise<void>;
  export function describe(nombre: string, fn: Fn): void;
  export function it(nombre: string, fn: Fn): void;
  export function beforeEach(fn: Fn): void;
  export function afterEach(fn: Fn): void;
  export const mock: {
    timers: {
      enable(o?: { apis?: string[]; now?: number | Date }): void;
      tick(ms: number): void;
      setTime(ms: number): void;
      reset(): void;
    };
  };
}
declare module 'node:assert/strict' {
  interface Assert {
    (valor: unknown, mensaje?: string): void;
    ok(valor: unknown, mensaje?: string): void;
    equal(real: unknown, esperado: unknown, mensaje?: string): void;
    notEqual(real: unknown, esperado: unknown, mensaje?: string): void;
    deepEqual(real: unknown, esperado: unknown, mensaje?: string): void;
    match(texto: string, patron: RegExp, mensaje?: string): void;
    throws(fn: () => unknown, esperado?: unknown): void;
    rejects(p: Promise<unknown> | (() => Promise<unknown>), esperado?: unknown): Promise<void>;
  }
  const assert: Assert;
  export default assert;
}
