import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { alcanza, costoInsumo, costoUnidad, maximoPosible, necesidades } from '../../src/app/core/calculos';
import { Insumo, Receta } from '../../src/app/core/models';

const ins = (id: string, stock: number, costo: number, unidad: Insumo['unidad'] = 'kg'): Insumo => ({
  id,
  nombre: id,
  unidad,
  stock,
  costo,
  min: 0,
});

// La masa (preparación propia) se hace con harina y huevos; los ravioles llevan masa y ricota
const harina = ins('harina', 10, 1000);
const huevo = ins('huevo', 30, 200, 'u');
const ricota = ins('ricota', 5, 6000);
const masaStock = (stock: number) => ins('masa', stock, 0);
const masa: Receta = {
  id: 'r-masa',
  ins: 'masa',
  rinde: 2,
  ing: [
    ['harina', 1],
    ['huevo', 4],
  ],
}; // 2 kg de masa
const ravioles: Receta = {
  id: 'r-rav',
  prod: 'p-rav',
  rinde: 10,
  ing: [
    ['masa', 1],
    ['ricota', 0.5],
  ],
}; // 10 cajas
const recetas = [masa, ravioles];

describe('Producción con preparaciones propias', () => {
  it('el costo de la masa sale de su receta y pasa a los ravioles', () => {
    const insumos = [harina, huevo, ricota, masaStock(0)];
    assert.equal(costoInsumo('masa', insumos, recetas), (1000 + 4 * 200) / 2); // 900 el kg
    assert.equal(costoUnidad(ravioles, insumos, recetas), (900 + 0.5 * 6000) / 10); // 390 la caja
  });

  it('si no hay masa hecha, se prepara en el momento con harina y huevos', () => {
    const insumos = [harina, huevo, ricota, masaStock(0)];
    const n = necesidades([[ravioles, 20]], insumos, recetas);
    assert.deepEqual(n.preparar, { 'r-masa': 2 });
    assert.equal(n.uso['harina'], 1);
    assert.equal(n.uso['huevo'], 4);
    assert.equal(n.uso['masa'], undefined);
    assert.equal(alcanza(n, insumos), true);
  });

  it('si hay masa hecha, se usa primero y solo se prepara lo que falta', () => {
    const insumos = [harina, huevo, ricota, masaStock(1.5)];
    const n = necesidades([[ravioles, 20]], insumos, recetas);
    assert.equal(n.uso['masa'], 1.5);
    assert.equal(n.preparar['r-masa'], 0.5);
  });

  it('para cuánto alcanza: lo limita lo que primero se acaba (acá la ricota)', () => {
    const insumos = [harina, huevo, ricota, masaStock(0)];
    // ricota 5 kg / 0,05 kg por caja = 100 cajas; harina alcanza para 20 kg de masa = 200 cajas
    assert.equal(maximoPosible(ravioles, insumos, recetas), 100);
    assert.equal(maximoPosible(ravioles, [harina, huevo, ins('ricota', 0, 6000), masaStock(0)], recetas), 0);
  });

  it('una preparación se puede hacer por adelantado, en kg con decimales', () => {
    const insumos = [harina, huevo, ricota, masaStock(0)];
    // huevos 30 / 4 por tanda de 2 kg = 15 kg de masa
    assert.equal(maximoPosible(masa, insumos, recetas, 0.1), 15);
  });

  it('no se cuelga si alguien arma una receta que se usa a sí misma', () => {
    const circular: Receta = { id: 'r-c', ins: 'c', rinde: 1, ing: [['c', 1]] };
    const insumos = [ins('c', 0, 0)];
    assert.equal(costoInsumo('c', insumos, [circular]), 0);
    assert.equal(alcanza(necesidades([[circular, 1]], insumos, [circular]), insumos), false);
  });
});
