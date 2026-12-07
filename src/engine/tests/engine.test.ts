import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findRecipes, apportion, calibrateStrengths, hexToOklab, deltaE, mixHex, inkModelFromHex, DISCLAIMER } from '../index.ts';
import type { Ink } from '../types.ts';

const inks: Ink[] = [
  { id: 'blanco', name: 'Blanco', hex: '#f4f2ee' },
  { id: 'negro', name: 'Negro', hex: '#1c1c1e' },
  { id: 'rojo', name: 'Rojo', hex: '#c4161c' },
  { id: 'amarillo', name: 'Amarillo', hex: '#f6c800' },
  { id: 'azul', name: 'Azul', hex: '#1d3f9a' },
];

test('OKLab: blanco y negro en los extremos de L', () => {
  assert.ok(Math.abs(hexToOklab('#ffffff')[0] - 1) < 1e-3);
  assert.ok(Math.abs(hexToOklab('#000000')[0]) < 1e-6);
  assert.equal(deltaE(hexToOklab('#123456'), hexToOklab('#123456')), 0);
});

test('una tinta pura se mezcla consigo misma sin cambiar', () => {
  const m = inkModelFromHex('#c4161c');
  assert.ok(deltaE(hexToOklab(mixHex([m, m], [1, 3])), hexToOklab('#c4161c')) < 1);
});

test('si el objetivo es una tinta que tengo, la receta es esa tinta', () => {
  const r = findRecipes('#1d3f9a', inks);
  assert.equal(r.recipes[0].components[0].inkId, 'azul');
  assert.equal(r.recipes[0].components[0].percent, 100);
  assert.ok(r.recipes[0].deltaE < 1);
});

test('gris medio sale de blanco + negro', () => {
  const r = findRecipes('#808080', inks);
  const ids = r.recipes[0].components.map((c) => c.inkId).sort();
  assert.deepEqual(ids, ['blanco', 'negro']);
  assert.ok(r.recipes[0].deltaE < 2);
});

test('naranja usa amarillo y rojo', () => {
  const r = findRecipes('#ff8800', inks);
  const ids = r.recipes[0].components.map((c) => c.inkId);
  assert.ok(ids.includes('amarillo') && ids.includes('rojo'));
});

test('porcentajes suman 100 y gotas suman el total', () => {
  for (const t of ['#7a9a5a', '#d9a08a', '#5a2a6a']) {
    for (const rec of findRecipes(t, inks, { totalDrops: 20 }).recipes) {
      assert.equal(rec.components.reduce((a, c) => a + c.percent, 0), 100);
      assert.equal(rec.components.reduce((a, c) => a + c.drops, 0), 20);
      assert.equal(rec.totalDrops, 20);
      assert.ok(rec.components.every((c) => c.drops >= 1));
    }
  }
});

test('respeta el máximo de tintas', () => {
  for (const rec of findRecipes('#5a2a6a', inks, { maxInks: 2 }).recipes) assert.ok(rec.components.length <= 2);
});

test('siempre incluye el aviso de receta orientativa', () => {
  assert.equal(findRecipes('#abcdef', inks).disclaimer, DISCLAIMER);
  assert.equal(findRecipes('#abcdef', []).recipes.length, 0);
});

test('avisa cuando el color queda lejos', () => {
  const r = findRecipes('#00ff00', [inks[0], inks[2]]); // solo blanco y rojo
  assert.equal(r.recipes[0].quality, 'lejano');
  assert.ok(r.recipes[0].warnings.length > 0);
});

test('apportion reparte con mínimo 1 y total exacto', () => {
  assert.deepEqual(apportion([0.5, 0.5], 10), [5, 5]);
  assert.deepEqual(apportion([0.98, 0.02], 10), [9, 1]);
  assert.equal(apportion([0.2, 0.3, 0.5], 7).reduce((a, b) => a + b, 0), 7);
});

test('calibración: recupera una tinta más fuerte de lo normal', () => {
  // Simulamos que el rojo real tiñe el doble de lo que supone el motor.
  const real = inks.map((i) => (i.id === 'rojo' ? { ...i, strength: 2 } : i));
  const model = (list: Ink[], ws: Record<string, number>) =>
    mixHex(Object.keys(ws).map((id) => inkModelFromHex(list.find((i) => i.id === id)!.hex, list.find((i) => i.id === id)!.strength ?? 1)), Object.values(ws));
  const tests = ([
    { blanco: 8, rojo: 2 },
    { amarillo: 7, rojo: 3 },
    { blanco: 5, rojo: 1, azul: 1 },
  ] as Record<string, number>[]).map((ws) => ({ parts: Object.entries(ws).map(([inkId, drops]) => ({ inkId, drops })), measuredHex: model(real, ws) }));

  const res = calibrateStrengths(inks, tests);
  assert.ok(res.errorAfter < res.errorBefore);
  assert.ok(res.errorAfter < 1.5, `error tras calibrar ${res.errorAfter}`);
  // La fuerza es relativa: lo que importa es que el rojo quede más fuerte que el resto.
  const s = (id: string) => res.inks.find((i) => i.id === id)!.strength!;
  assert.ok(s('rojo') / s('blanco') > 1.4 && s('rojo') / s('amarillo') > 1.4, JSON.stringify(res.inks));
});
test('pasteles muy claros: mezcla grande con poquito color, no blanco solo', async () => {
  const { findRecipes, deltaE, hexToOklab } = await import('../index.ts');
  const inks = [
    { id: 'blanco', name: 'Blanco', hex: '#f4f2ec' }, { id: 'negro', name: 'Negro', hex: '#151515' },
    { id: 'rojo', name: 'Rojo', hex: '#c8102e' }, { id: 'amarillo', name: 'Amarillo', hex: '#ffcc00' },
    { id: 'azul', name: 'Azul', hex: '#1f3f99' }, { id: 'verde', name: 'Verde', hex: '#118a4a' },
  ];
  for (const hex of ['#e8e3b4', '#bee2b3']) {
    const r = findRecipes(hex, inks, { alternatives: 1 }).recipes[0];
    assert.ok(r.components.length > 1, `${hex}: ${r.components.map((c) => c.name).join(', ')}`);
    assert.ok(r.totalDrops > 40, `${hex}: ${r.totalDrops} gotas`);
    assert.ok(deltaE(hexToOklab(r.predictedHex), hexToOklab(hex)) < 4);
  }
  // Un color intenso sigue con una mezcla pequeña.
  assert.ok(findRecipes('#c43030', inks, { alternatives: 1 }).recipes[0].totalDrops <= 40);
});
