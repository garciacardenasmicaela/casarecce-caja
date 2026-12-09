import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';
import { EventoVenta } from '../../src/app/core/models';
import { DatosService } from '../../src/app/services/datos.service';
import { crearEntorno, esperar } from '../ayuda';

const fila = (o: Record<string, unknown> = {}) => ({
  id: 'v1',
  creada: new Date().toISOString(),
  rol: 'cajero',
  origen: 'local',
  descuento_pct: 0,
  subtotal: 8400,
  total: 9240,
  saldo: 0,
  cliente: null,
  saldada: null,
  anulada: null,
  anulada_rol: null,
  motivo_anulacion: null,
  venta_items: [{ producto_id: 'p1', nombre: 'Ravioles', cantidad: 1, precio: 8400, costo_unitario: 3000 }],
  pagos: [{ id: 'g1', creado: new Date().toISOString(), medio: 'tarjeta', base: 8400, monto: 9240, es_saldo: false, rol: 'cajero' }],
  ...o,
});

function montar(rol: 'dueno' | 'cajero' = 'cajero') {
  const e = crearEntorno();
  e.supabase.tablas = {
    productos: [{ id: 'p1', nombre: 'Ravioles', categoria: 'pastas', precio: 8400, stock: 10, unidad: 'plancha' }],
    ventas: [fila()],
    cierres_dia: [{ dia: '2026-11-30', cerrado: '2026-12-01T03:01:00Z', datos: { ventas: 1000 } }],
  };
  const d = e.obtener(DatosService);
  d.usuario.set(rol);
  return { e, d };
}

describe('DatosService (el store de la caja)', () => {
  afterEach(() => mock.timers.reset());

  it('lee de la base y arma productos y movimientos con sus tipos', async () => {
    const { d } = montar();
    await d.cargar();
    assert.equal(d.productos().length, 1);
    const v = d.eventos()[0] as EventoVenta;
    assert.equal(v.tipo, 'venta');
    assert.equal(v.total, 9240);
    assert.deepEqual(v.pagos, [{ medio: 'tarjeta', base: 8400, monto: 9240 }]);
    assert.equal(d.ventasDeHoy().length, 1);
    assert.equal(d.listo(), true);
  });

  it('el cajero no pide insumos, recetas ni compras', async () => {
    const { e, d } = montar('cajero');
    await d.cargar();
    const tablas = e.supabase.consultas.map((c) => c.tabla);
    for (const t of ['insumos', 'recetas', 'compras', 'auditoria']) assert.ok(!tablas.includes(t), t);
  });

  it('en memoria solo los últimos días y las señas sin cobrar', async () => {
    const { e, d } = montar();
    await d.cargar();
    const ventas = e.supabase.consultas.find((c) => c.tabla === 'ventas' && c.operaciones.some((o) => o.op === 'or'))!;
    const filtro = String(ventas.operaciones.find((o) => o.op === 'or')!.args[0]);
    assert.match(filtro, /creada\.gte\./);
    assert.match(filtro, /saldo\.gt\.0,saldada\.is\.null,anulada\.is\.null/);
  });

  it('las ventas sin internet se muestran y descuentan stock sin tocar la lista original', async () => {
    const { d } = montar();
    await d.cargar();
    const antes = d.productos();
    const evento: EventoVenta = {
      tipo: 'venta',
      id: 'local-1',
      t: Date.now(),
      items: [],
      medio: 'efectivo',
      desc: 0,
      sub: 0,
      total: 8400,
      pagos: [],
      origen: 'local',
      pendiente: true,
    };
    d.setLocales([{ evento, items: [{ pid: 'p1', cant: 3 }] }]);
    assert.equal(d.productos()[0].stock, 7);
    assert.equal(antes[0].stock, 10, 'la lista anterior no se modificó (inmutable)');
    assert.ok(d.eventos().some((x) => 'id' in x && x.id === 'local-1'));
    d.setLocales([]);
    assert.equal(d.productos()[0].stock, 10);
  });

  it('ejecutar: si la base dice que no, lanza el mensaje para la persona', async () => {
    const { e, d } = montar();
    e.supabase.rpcRespuestas['registrar_venta'] = { data: { ok: false, motivo: 'sin_stock', producto: 'Ravioles', quedan: 2 } };
    await assert.rejects(d.ejecutar('registrar_venta', {}, false), /Solo quedan 2 de Ravioles/);
    e.supabase.rpcRespuestas['anular_venta'] = { data: { ok: false, motivo: 'dia_cerrado' } };
    await assert.rejects(d.ejecutar('anular_venta', {}, false), /día ya está cerrado/);
  });

  it('día cerrado según los cierres de la base', async () => {
    const { d } = montar();
    await d.cargar();
    assert.equal(d.diaCerrado(new Date(2026, 10, 30, 15)), true);
    assert.equal(d.diaCerrado(new Date(2026, 11, 1, 15)), false);
  });
});

describe('Cierres con la fecha simulada', () => {
  afterEach(() => mock.timers.reset());

  it('al pasar la medianoche cambia el día y le pide a la base que cierre lo pendiente', async () => {
    mock.timers.enable({ apis: ['Date'], now: new Date(2026, 11, 1, 23, 59) });
    const { e, d } = montar('dueno');
    await d.cargar();
    assert.equal(d.hoy(), '2026-12-01');
    d.revisarMedianoche(); // misma fecha: no hace nada
    assert.equal(e.supabase.rpcs.filter((r) => r.nombre === 'cerrar_pendientes').length, 0);

    mock.timers.setTime(new Date(2026, 11, 2, 0, 2).getTime());
    e.supabase.tablas['cierres_dia'] = [
      { dia: '2026-11-30', cerrado: '2026-12-01T03:01:00Z', datos: {} },
      { dia: '2026-12-01', cerrado: '2026-12-02T03:01:00Z', datos: { ventas: 9240 } },
    ];
    d.revisarMedianoche();
    assert.equal(d.hoy(), '2026-12-02');
    await esperar();
    await esperar();
    assert.equal(e.supabase.rpcs.filter((r) => r.nombre === 'cerrar_pendientes').length, 1);
    assert.deepEqual(d.cierresNuevos(), { dias: ['2026-12-01'], anios: [] });
    assert.equal(d.diaCerrado(new Date(2026, 11, 1, 12)), true);
  });

  it('el aviso de cierre sale una sola vez (al recargar no repite los cierres viejos)', async () => {
    mock.timers.enable({ apis: ['Date'], now: new Date(2026, 11, 2, 9, 0) });
    const { e, d } = montar('dueno');
    e.supabase.tablas['cierres_dia'] = [{ dia: '2026-12-01', cerrado: '2026-12-02T03:01:00Z', datos: {} }];
    await d.cerrarPendientes(true);
    d.cierresNuevos.set(null);
    await d.cerrarPendientes(true); // como si se recargara la página
    assert.equal(d.cierresNuevos(), null);
    e.supabase.tablas['cierres_dia'] = [
      { dia: '2026-12-01', cerrado: '2026-12-02T03:01:00Z', datos: {} },
      { dia: '2026-12-02', cerrado: '2026-12-03T03:01:00Z', datos: {} },
    ];
    await d.cerrarPendientes(true);
    assert.deepEqual(d.cierresNuevos(), { dias: ['2026-12-02'], anios: [] });
  });

  it('las ventas de ayer ya no cuentan como de hoy', async () => {
    mock.timers.enable({ apis: ['Date'], now: new Date(2026, 11, 1, 20, 0) });
    const { d } = montar();
    await d.cargar();
    assert.equal(d.ventasDeHoy().length, 1);
    mock.timers.setTime(new Date(2026, 11, 2, 9, 0).getTime());
    d.usuario.set(null); // sin usuario: solo cambia el día
    d.revisarMedianoche();
    assert.equal(d.ventasDeHoy().length, 0);
  });
});
