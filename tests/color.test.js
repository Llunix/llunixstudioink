import { test } from 'node:test';
import assert from 'node:assert/strict';
import { solveRecipe, toDrops, hexToLab, deltaE } from '../src/color.js';

const inks = [['k', 'Negro', '#151515'], ['w', 'Blanco', '#f4f2ec'], ['r', 'Rojo', '#c8102e'], ['y', 'Amarillo', '#ffcc00'], ['b', 'Azul', '#1f3f99']]
  .map(([id, name, hex]) => ({ id, name, hex }));

test('una tinta igual al objetivo da ΔE 0', () => {
  const [best] = solveRecipe(inks, hexToLab('#c8102e'));
  assert.equal(best.parts.length, 1);
  assert.ok(best.deltaE < 0.01);
});

test('los porcentajes suman 100', () => {
  for (const t of ['#ff8800', '#5b3a29', '#e8b4b8']) for (const r of solveRecipe(inks, hexToLab(t)))
    assert.equal(r.parts.reduce((s, p) => s + p.pct, 0), 100);
});

test('naranja sale de amarillo + rojo', () => {
  const [best] = solveRecipe(inks, hexToLab('#ff8800'));
  assert.deepEqual(best.parts.map(p => p.inkId).sort(), ['r', 'y']);
});

test('gotas: suman el total y cada tinta usada tiene al menos 1', () => {
  const d = toDrops([{ pct: 95 }, { pct: 3 }, { pct: 2 }], 20);
  assert.equal(d.reduce((a, b) => a + b, 0), 20);
  assert.ok(d.every(x => x >= 1));
});

test('CIEDE2000 par de referencia (Sharma et al.)', () => {
  assert.ok(Math.abs(deltaE([50, 2.6772, -79.7751], [50, 0, -82.7485]) - 2.0425) < 1e-3);
});
