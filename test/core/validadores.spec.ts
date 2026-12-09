import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { FormControl, FormGroup } from '@angular/forms';
import { num } from '../../src/app/core/utils/formatos';
import { mensajeDe, numero, obligatorio, revisar } from '../../src/app/core/utils/validadores';

describe('Números escritos como en Argentina', () => {
  it('entiende puntos de miles y coma decimal', () => {
    assert.equal(num('22.000'), 22000);
    assert.equal(num('1,5'), 1.5);
    assert.equal(num('$ 1.234,50'), 1234.5);
    assert.equal(num('2.5'), 2.5);
    assert.ok(Number.isNaN(num('')));
  });
});

describe('Validadores de los formularios', () => {
  it('obligatorio no acepta solo espacios', () => {
    const c = new FormControl('   ', { validators: [obligatorio('Poné el nombre')] });
    assert.equal(mensajeDe(c), 'Poné el nombre');
    c.setValue('Harina');
    assert.equal(mensajeDe(c), null);
  });

  it('numero: límites, enteros y texto que no es número', () => {
    const c = new FormControl('', { validators: [numero({ min: 1, max: 100, entero: true })] });
    assert.equal(mensajeDe(c), null, 'vacío pasa (para eso está obligatorio)');
    c.setValue('abc');
    assert.match(mensajeDe(c)!, /solo números/);
    c.setValue('2,5');
    assert.match(mensajeDe(c)!, /entero/);
    c.setValue('150');
    assert.match(mensajeDe(c)!, /100 o menos/);
    c.setValue('1.000');
    assert.match(mensajeDe(c)!, /100 o menos/, '1.000 son mil');
    c.setValue('15');
    assert.equal(mensajeDe(c), null);
  });

  it('el máximo puede depender de otro dato (ej. el stock)', () => {
    let stock = 3;
    const c = new FormControl('4', { validators: [numero({ min: 1, maxDe: () => stock })] });
    assert.match(mensajeDe(c)!, /3 o menos/);
    stock = 10;
    c.updateValueAndValidity();
    assert.equal(mensajeDe(c), null);
  });

  it('revisar marca todos los campos para que se vean los errores', () => {
    const f = new FormGroup({ a: new FormControl('', { validators: [obligatorio()] }) });
    assert.equal(revisar(f), false);
    assert.equal(f.controls.a.touched, true);
    f.controls.a.setValue('x');
    assert.equal(revisar(f), true);
  });
});
