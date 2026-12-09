import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fraseComparacion, periodoAnterior } from '../../src/app/core/comparar';

describe('Comparaciones en una frase', () => {
  it('un mes ya terminado se compara con el mes anterior entero', () => {
    const [a, z, enCurso] = periodoAnterior('mes', new Date(2026, 10, 1), new Date(2026, 11, 1), new Date(2026, 11, 15));
    assert.deepEqual([a, z, enCurso], [new Date(2026, 9, 1), new Date(2026, 10, 1), false]);
    assert.equal(fraseComparacion('mes', 112000, 100000, false, new Date(2026, 10, 1)), 'Vendiste 12 % más que el mes anterior.');
  });

  it('el mes en curso se compara hasta el mismo día del mes pasado', () => {
    const ahora = new Date(2026, 11, 10, 18, 0);
    const [a, z, enCurso] = periodoAnterior('mes', new Date(2026, 11, 1), new Date(2027, 0, 1), ahora);
    assert.equal(enCurso, true);
    assert.deepEqual(a, new Date(2026, 10, 1));
    assert.deepEqual(z, new Date(2026, 10, 10, 18, 0));
    assert.equal(
      fraseComparacion('mes', 90000, 100000, true, new Date(2026, 11, 1)),
      'Vas vendiendo 10 % menos que a esta altura del mes pasado.',
    );
  });

  it('un día se compara con el mismo día de la semana pasada', () => {
    const jueves = new Date(2026, 11, 3);
    const [a, z] = periodoAnterior('dia', jueves, new Date(2026, 11, 4), new Date(2026, 11, 3, 12, 30));
    assert.deepEqual(a, new Date(2026, 10, 26));
    assert.deepEqual(z, new Date(2026, 10, 26, 12, 30));
    assert.equal(fraseComparacion('dia', 50000, 50000, true, jueves), 'Vas vendiendo lo mismo que el jueves pasado a esta hora.');
  });

  it('el año se compara con el año anterior', () => {
    const [a, z] = periodoAnterior('año', new Date(2025, 0, 1), new Date(2026, 0, 1), new Date(2026, 5, 1));
    assert.deepEqual([a, z], [new Date(2024, 0, 1), new Date(2025, 0, 1)]);
  });

  it('sin ventas en el período anterior no hay frase', () => {
    assert.equal(fraseComparacion('semana', 30000, 0, false, new Date()), null);
  });
});
