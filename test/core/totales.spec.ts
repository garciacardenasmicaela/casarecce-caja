import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { costoTanda, costoUnidad, margen, porMedioDe, precioSugerido, resumen, sugerido } from '../../src/app/core/calculos';
import { Evento, Insumo, Producto, Receta } from '../../src/app/core/models';

const insumos: Insumo[] = [
  { id: 'harina', nombre: 'Harina', unidad: 'kg', stock: 10, costo: 1000, min: 5 },
  { id: 'huevo', nombre: 'Huevos', unidad: 'u', stock: 12, costo: 250, min: 30 },
];
const productos: Producto[] = [
  {
    id: 'tag',
    nombre: 'Tagliatelle',
    categoria: 'pastas',
    precio: 3000,
    stock: 5,
    unidad: 'paquete',
    enWeb: true,
    suelto: 'unidad',
    remanente: 0,
  },
];
const receta: Receta = {
  id: 'r1',
  prod: 'tag',
  rinde: 4,
  ing: [
    ['harina', 2],
    ['huevo', 8],
  ],
};

const venta = (o: Partial<Extract<Evento, { tipo: 'venta' }>> = {}): Evento => ({
  tipo: 'venta',
  id: 'v' + Math.random(),
  t: 0,
  items: [{ pid: 'tag', cant: 2, precio: 3000, costoU: 1000 }],
  medio: 'efectivo',
  desc: 0,
  sub: 6000,
  total: 6000,
  pagos: [{ medio: 'efectivo', base: 6000, monto: 6000 }],
  origen: 'local',
  ...o,
});

describe('Costos y márgenes de las recetas', () => {
  it('costo de una tanda y de una unidad', () => {
    assert.equal(costoTanda(receta, insumos), 2 * 1000 + 8 * 250);
    assert.equal(costoUnidad(receta, insumos), 1000);
    assert.equal(costoUnidad(undefined, insumos), 0);
  });

  it('margen sobre el precio y precio sugerido redondeado a $100', () => {
    assert.equal(Math.round(margen(receta, productos, insumos) * 100), 67); // (3000 - 1000) / 3000
    assert.equal(precioSugerido(receta, insumos, 40), 1700); // 1000 / 0,6 = 1666,67 → 1700
  });

  it('lista de compras: cuánto comprar para tener 3 veces el mínimo', () => {
    assert.equal(sugerido(insumos[0]), 5); // 15 - 10
    assert.equal(sugerido(insumos[1]), 80); // 90 - 12 = 78 → de a 10
  });
});

describe('Totales de un período', () => {
  it('ventas, costo de lo vendido y ganancia; las anuladas no cuentan', () => {
    const ev: Evento[] = [
      venta(),
      venta({ anulada: { t: 1, user: 'dueno', motivo: 'error' } }),
      { tipo: 'compra', t: 0, ins: 'harina', nombre: 'Harina', unidad: 'kg', cant: 5, monto: 5000 },
      { tipo: 'imprevisto', t: 0, ins: 'huevo', nombre: 'Huevos', unidad: 'u', cant: 2, costo: 500, motivo: 'se rompieron' },
      { tipo: 'prod', t: 0, rec: 'r1', prod: 'tag', nombre: 'Tagliatelle', unidades: 4, costo: 4000 },
    ];
    const r = resumen(ev);
    assert.equal(r.ventas, 6000);
    assert.equal(r.nVentas, 1);
    assert.equal(r.costoVendido, 2000);
    assert.equal(r.compras, 5000);
    assert.equal(r.imprevistos, 500);
    assert.equal(r.ganancia, 6000 - 2000 - 500);
    assert.deepEqual(r.porProd['tag'], { fab: 4, costoFab: 4000, vend: 2, ventas: 6000, costoVend: 2000 });
  });

  it('señas: el saldo pendiente y el recargo del cobro posterior', () => {
    const ev: Evento[] = [
      venta({ total: 30000, sub: 30000, saldo: 20000, cliente: 'Marta', items: [] }),
      { tipo: 'cobro', id: 'c1', t: 0, ref: 'x', cliente: 'Marta', pagos: [{ medio: 'tarjeta', base: 20000, monto: 22000 }], extra: 2000 },
    ];
    const r = resumen(ev);
    assert.equal(r.pendiente, 20000);
    assert.equal(r.ventas, 32000);
  });

  it('por medio de pago: cuenta ventas y plata de cada medio', () => {
    const pm = porMedioDe([
      venta(),
      venta({
        pagos: [
          { medio: 'efectivo', base: 1000, monto: 1000 },
          { medio: 'tarjeta', base: 5000, monto: 5500 },
        ],
      }),
    ]);
    assert.deepEqual(pm.efectivo, { n: 2, m: 7000 });
    assert.deepEqual(pm.tarjeta, { n: 1, m: 5500 });
    assert.deepEqual(pm.qr, { n: 0, m: 0 });
  });
});
