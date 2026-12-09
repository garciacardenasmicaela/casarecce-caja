import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { conRecargo, porcentaje, redondear, sinRecargo, sumar } from '../../src/app/core/utils/dinero';

describe('dinero (pesos y % enteros)', () => {
  it('recargo de tarjeta del 10 % sin errores de coma', () => {
    assert.equal(conRecargo(8400, 10), 9240);
    assert.equal(conRecargo(15, 10), 17); // 16,5 → 17 (con 15 × 1,1 daba 16,500000000000004)
    assert.equal(conRecargo(12345, 10), 13580);
  });

  it('quitar el recargo es la cuenta inversa', () => {
    for (let m = 0; m <= 50000; m += 7) assert.equal(sinRecargo(conRecargo(m, 10), 10), m);
  });

  it('el porcentaje redondea a pesos enteros (mitad para arriba)', () => {
    assert.equal(porcentaje(12600, 10), 1260);
    assert.equal(porcentaje(105, 10), 11); // 10,5 → 11
    assert.equal(porcentaje(1000, 0), 0);
  });

  it('redondear y sumar trabajan en pesos enteros', () => {
    assert.equal(redondear(1234.5), 1235);
    assert.equal(redondear(Number.NaN), 0);
    assert.equal(sumar([0.4, 0.4, 0.4]), 0);
    assert.equal(sumar([1000, 2500.6]), 3501);
  });
});
