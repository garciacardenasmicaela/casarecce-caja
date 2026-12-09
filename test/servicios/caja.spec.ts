import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { EventoVenta } from '../../src/app/core/models';
import { CajaService } from '../../src/app/services/caja.service';
import { ColaService } from '../../src/app/services/cola.service';
import { DatosService } from '../../src/app/services/datos.service';
import { SesionService } from '../../src/app/services/sesion.service';
import { crearEntorno } from '../ayuda';

/** Cola falsa: guarda en memoria lo que se mandaría sin internet. */
class ColaFalsa {
  readonly guardadas: { p: Record<string, unknown>; evento: EventoVenta }[] = [];
  readonly descartadas: string[] = [];
  async descartar(id: string) {
    this.descartadas.push(id);
  }
  esperando = () => this.guardadas;
  lista = () => this.guardadas.filter((g) => !this.descartadas.includes(String(g.p['id']))).map((g) => ({ id: String(g.p['id']) }));
  async guardar(p: Record<string, unknown>, evento: EventoVenta) {
    this.guardadas.push({ p, evento });
  }
}

async function montar() {
  const alSalir: (() => void)[] = [];
  const e = crearEntorno([
    { provide: ColaService, useClass: ColaFalsa },
    { provide: SesionService, useValue: { cuandoSalga: (f: () => void) => alSalir.push(f) } },
  ]);
  e.supabase.tablas = { productos: [{ id: 'p1', nombre: 'Ravioles', categoria: 'pastas', precio: 8400, stock: 10, unidad: 'plancha' }] };
  const datos = e.obtener(DatosService);
  datos.usuario.set('cajero');
  await datos.cargar();
  return {
    e,
    datos,
    caja: e.obtener(CajaService),
    cola: e.obtener(ColaService) as unknown as ColaFalsa,
    salir: () => alSalir.forEach((f) => f()),
  };
}

describe('CajaService: cobrar', () => {
  it('manda a la base solo productos, cantidades y el medio (los precios los pone la base)', async () => {
    const { e, caja, datos } = await montar();
    e.supabase.rpcRespuestas['registrar_venta'] = (a) => ({
      data: { ok: true, id: (a['p'] as { id: string }).id, ahora: 9240, saldo: 0, creada: 'x' },
    });
    caja.agregar(datos.prod('p1')!);
    caja.setMedio('tarjeta');
    assert.equal(caja.calc().total, 9240);
    const r = await caja.cobrar();
    const p = e.supabase.rpcs.find((x) => x.nombre === 'registrar_venta')!.args as { p: Record<string, unknown> };
    assert.deepEqual(p.p['items'], [{ producto_id: 'p1', cantidad: 1 }]);
    assert.equal(p.p['medio'], 'tarjeta');
    assert.match(String(p.p['id']), /^[0-9a-f-]{36}$/, 'cada venta lleva su número (para no duplicarla)');
    assert.equal(r.ahora, 9240);
    assert.equal(caja.venta().lineas.length, 0, 'la venta se vacía');
  });

  it('sin internet: la venta queda guardada en la computadora con el mismo número', async () => {
    const { e, caja, datos, cola } = await montar();
    e.supabase.rpcRespuestas['registrar_venta'] = { error: { message: 'TypeError: Failed to fetch' } };
    caja.agregar(datos.prod('p1')!);
    const r = await caja.cobrar();
    assert.equal(r.sinInternet, true);
    assert.equal(cola.guardadas.length, 1);
    assert.equal(cola.guardadas[0].p['id'], cola.guardadas[0].evento.id);
    assert.equal(cola.guardadas[0].evento.pendiente, true);
    assert.equal(cola.guardadas[0].evento.total, 8400);
  });

  it('si la base rechaza la venta (no es falta de internet) muestra el error y no la guarda', async () => {
    const { e, caja, datos, cola } = await montar();
    e.supabase.rpcRespuestas['registrar_venta'] = { data: { ok: false, motivo: 'sin_stock', producto: 'Ravioles', quedan: 0 } };
    caja.agregar(datos.prod('p1')!);
    await assert.rejects(caja.cobrar(), /Solo quedan 0/);
    assert.equal(cola.guardadas.length, 0);
    assert.equal(caja.venta().lineas.length, 1, 'la venta sigue armada para corregir');
  });

  it('no deja agregar más de lo que hay en stock', async () => {
    const { caja, datos } = await montar();
    const p = { ...datos.prod('p1')!, stock: 1 };
    assert.equal(caja.agregar(p), null);
    assert.match(caja.agregar(p)!, /Solo quedan 1/);
  });

  it('Deshacer: anula en la base y la venta vuelve a quedar armada para corregirla', async () => {
    const { e, caja, datos } = await montar();
    e.supabase.rpcRespuestas['registrar_venta'] = (a) => ({
      data: { ok: true, id: (a['p'] as { id: string }).id, ahora: 8400, saldo: 0, creada: 'x' },
    });
    caja.agregar(datos.prod('p1')!);
    caja.setMedio('tarjeta');
    const r = await caja.cobrar();
    assert.equal(caja.venta().lineas.length, 0);
    await caja.deshacer(r.id);
    assert.deepEqual(e.supabase.rpcs.find((x) => x.nombre === 'deshacer_venta')!.args, { p_venta: r.id });
    assert.deepEqual(caja.venta().lineas, [{ pid: 'p1', cant: 1 }]);
    assert.equal(caja.venta().medio, 'tarjeta');
    await assert.rejects(caja.deshacer(r.id), /ya no se puede deshacer/); // solo una vez
  });

  it('Deshacer una venta hecha sin internet: se saca de la cola, no va a la base', async () => {
    const { e, caja, datos, cola } = await montar();
    e.supabase.rpcRespuestas['registrar_venta'] = { error: { message: 'Failed to fetch' } };
    caja.agregar(datos.prod('p1')!);
    const r = await caja.cobrar();
    await caja.deshacer(r.id);
    assert.deepEqual(cola.descartadas, [r.id]);
    assert.equal(
      e.supabase.rpcs.some((x) => x.nombre === 'deshacer_venta'),
      false,
    );
  });

  it('Deshacer una venta sin internet que ya se mandó (volvió la conexión): se deshace en la base', async () => {
    const { e, caja, datos, cola } = await montar();
    e.supabase.rpcRespuestas['registrar_venta'] = { error: { message: 'Failed to fetch' } };
    caja.agregar(datos.prod('p1')!);
    const r = await caja.cobrar();
    cola.guardadas.length = 0; // la cola ya la mandó
    await caja.deshacer(r.id);
    assert.deepEqual(e.supabase.rpcs.find((x) => x.nombre === 'deshacer_venta')!.args, { p_venta: r.id });
  });

  it('si la venta entró pero falla al volver a leer, no se guarda otra vez como "sin internet"', async () => {
    const { e, caja, datos, cola } = await montar();
    e.supabase.rpcRespuestas['registrar_venta'] = (a) => ({
      data: { ok: true, id: (a['p'] as { id: string }).id, ahora: 8400, saldo: 0, creada: 'x' },
    });
    caja.agregar(datos.prod('p1')!);
    e.supabase.tablas['productos'] = () => ({ error: { message: 'Failed to fetch' } });
    const r = await caja.cobrar();
    assert.equal(r.sinInternet, undefined);
    assert.equal(cola.guardadas.length, 0);
  });

  it('al salir, la venta a medio armar se borra', async () => {
    const { caja, datos, salir } = await montar();
    caja.agregar(datos.prod('p1')!);
    salir();
    assert.equal(caja.venta().lineas.length, 0);
  });
});
