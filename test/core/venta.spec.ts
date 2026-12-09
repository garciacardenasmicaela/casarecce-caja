import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { calcularVenta, VentaEnCurso, ventaIncompleta, ventaNueva, vuelto } from '../../src/app/core/calculos';

const PRECIOS: Record<string, number> = { ravioles: 8400, salsa: 4200, torta: 15000 };
const precio = (pid: string) => PRECIOS[pid] ?? 0;
const venta = (v: Partial<VentaEnCurso>): VentaEnCurso => ({ ...ventaNueva(), ...v });

describe('Venta: cuentas de la caja', () => {
  it('efectivo: suma los productos', () => {
    const c = calcularVenta(
      venta({
        lineas: [
          { pid: 'ravioles', cant: 2 },
          { pid: 'salsa', cant: 1 },
        ],
      }),
      precio,
    );
    assert.equal(c.sub, 21000);
    assert.equal(c.total, 21000);
    assert.equal(c.efectivo, 21000);
    assert.deepEqual(c.pagos, [{ medio: 'efectivo', base: 21000, monto: 21000 }]);
  });

  it('tarjeta: suma 10 % de recargo', () => {
    const c = calcularVenta(venta({ lineas: [{ pid: 'ravioles', cant: 1 }], medio: 'tarjeta' }), precio);
    assert.equal(c.total, 9240);
    assert.equal(c.rec, 840);
    assert.equal(c.efectivo, 0);
  });

  it('descuento y después recargo (igual que la base)', () => {
    const c = calcularVenta(venta({ lineas: [{ pid: 'torta', cant: 1 }], desc: 15, medio: 'tarjeta' }), precio);
    assert.equal(c.desc, 2250);
    assert.equal(c.neto, 12750);
    assert.equal(c.total, 14025);
  });

  it('vuelto: cuánto devolver, o cuánto falta (negativo)', () => {
    const c = calcularVenta(venta({ lineas: [{ pid: 'ravioles', cant: 1 }] }), precio);
    assert.equal(vuelto(10000, c), 1600);
    assert.equal(vuelto(8000, c), -400);
    assert.equal(vuelto(null, c), null);
    const t = calcularVenta(venta({ lineas: [{ pid: 'ravioles', cant: 1 }], medio: 'tarjeta' }), precio);
    assert.equal(vuelto(10000, t), null, 'con tarjeta no hay vuelto');
  });

  it('dos medios: parte en efectivo y el resto con tarjeta (con su recargo)', () => {
    const c = calcularVenta(
      venta({ lineas: [{ pid: 'torta', cant: 1 }], mixto: true, medio: 'efectivo', medio2: 'tarjeta', monto1: 10000 }),
      precio,
    );
    assert.deepEqual(c.pagos, [
      { medio: 'efectivo', base: 10000, monto: 10000 },
      { medio: 'tarjeta', base: 5000, monto: 5500 },
    ]);
    assert.equal(c.total, 15500);
    assert.equal(c.efectivo, 10000);
    const sinMonto = venta({ lineas: [{ pid: 'torta', cant: 1 }], mixto: true, monto1: null });
    assert.equal(ventaIncompleta(sinMonto, calcularVenta(sinMonto, precio)), true, 'falta cuánto paga con el primer medio');
  });

  it('seña: lo que deja ahora y el saldo que queda', () => {
    const v = venta({ lineas: [{ pid: 'torta', cant: 2 }], sena: true, cliente: 'Marta', abona: 10000 });
    const c = calcularVenta(v, precio);
    assert.equal(c.ahora, 10000);
    assert.equal(c.saldo, 20000);
    assert.equal(c.total, 30000);
    assert.equal(ventaIncompleta(v, c), false);
  });

  it('seña con tarjeta: el saldo se calcula sin el recargo', () => {
    const c = calcularVenta(
      venta({ lineas: [{ pid: 'torta', cant: 1 }], sena: true, cliente: 'Ana', abona: 5500, medio: 'tarjeta' }),
      precio,
    );
    assert.equal(c.ahora, 5500);
    assert.equal(c.saldo, 10000);
  });

  it('seña incompleta: falta el nombre o lo que deja', () => {
    const sinNombre = venta({ lineas: [{ pid: 'torta', cant: 1 }], sena: true, cliente: ' ', abona: 5000 });
    assert.equal(ventaIncompleta(sinNombre, calcularVenta(sinNombre, precio)), true);
    const todo = venta({ lineas: [{ pid: 'torta', cant: 1 }], sena: true, cliente: 'Ana', abona: 15000 });
    assert.equal(ventaIncompleta(todo, calcularVenta(todo, precio)), true, 'si paga todo no es seña');
  });

  it('no cobra de más aunque escriban un monto mayor al total', () => {
    const c = calcularVenta(venta({ lineas: [{ pid: 'salsa', cant: 1 }], sena: true, cliente: 'X', abona: 999999 }), precio);
    assert.equal(c.ahora, 4200);
    assert.equal(c.saldo, 0);
  });
});
