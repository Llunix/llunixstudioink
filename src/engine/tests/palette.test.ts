import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractPalette, sampleAt, oklabToHex, hexToOklab, deltaE, hexToRgb } from '../index.ts';

/** Imagen sintética: fondo + rectángulos de colores. */
function image(w: number, h: number, bg: string, rects: { hex: string; x: number; y: number; w: number; h: number }[]) {
  const data = new Uint8ClampedArray(w * h * 4);
  const put = (x: number, y: number, hex: string) => {
    const [r, g, b] = hexToRgb(hex).map((v) => Math.round(v * 255));
    const i = (y * w + x) * 4;
    data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 255;
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) put(x, y, bg);
  for (const rc of rects) for (let y = rc.y; y < rc.y + rc.h; y++) for (let x = rc.x; x < rc.x + rc.w; x++) put(x, y, rc.hex);
  return data;
}

test('OKLab ida y vuelta', () => {
  for (const hex of ['#c4161c', '#1d3f9a', '#f6c800', '#808080', '#ffffff', '#000000']) {
    assert.equal(oklabToHex(hexToOklab(hex)), hex);
  }
});

test('encuentra los colores de un diseño y marca el fondo blanco', () => {
  const data = image(200, 200, '#ffffff', [
    { hex: '#c4161c', x: 20, y: 20, w: 60, h: 60 },
    { hex: '#1d3f9a', x: 100, y: 20, w: 60, h: 60 },
    { hex: '#f6c800', x: 20, y: 110, w: 60, h: 60 },
    { hex: '#111111', x: 100, y: 110, w: 30, h: 60 },
  ]);
  const pal = extractPalette(data, 200, 200, { colors: 4 });
  for (const hex of ['#c4161c', '#1d3f9a', '#f6c800', '#111111', '#ffffff']) {
    const near = pal.find((c) => deltaE(c.lab, hexToOklab(hex)) < 2);
    assert.ok(near, `falta ${hex}: ${pal.map((c) => c.hex).join(' ')}`);
  }
  const bg = pal.filter((c) => c.isBackground);
  assert.equal(bg.length, 1);
  assert.ok(deltaE(bg[0].lab, hexToOklab('#ffffff')) < 2);
  const sum = pal.reduce((a, c) => a + c.share, 0);
  assert.ok(sum > 0.98 && sum <= 1.0001);
});

test('no inventa colores si la imagen tiene menos de los pedidos', () => {
  const data = image(50, 50, '#ffffff', [{ hex: '#c4161c', x: 10, y: 10, w: 30, h: 30 }]);
  const pal = extractPalette(data, 50, 50, { colors: 8 });
  assert.equal(pal.length, 2);
});

test('misma foto, misma paleta', () => {
  const data = image(120, 80, '#eeeeee', [{ hex: '#2a7f3b', x: 5, y: 5, w: 50, h: 50 }, { hex: '#b06030', x: 60, y: 20, w: 40, h: 40 }]);
  assert.deepEqual(extractPalette(data, 120, 80).map((c) => c.hex), extractPalette(data, 120, 80).map((c) => c.hex));
});

test('ignora píxeles transparentes', () => {
  const data = image(40, 40, '#c4161c', []);
  for (let i = 0; i < 40 * 20 * 4; i += 4) data[i + 3] = 0;
  const pal = extractPalette(data, 40, 40, { colors: 4 });
  assert.equal(pal.length, 1);
  assert.equal(pal[0].hex, '#c4161c');
});

test('sampleAt promedia el círculo tocado', () => {
  const data = image(30, 30, '#1d3f9a', []);
  assert.equal(sampleAt(data, 30, 30, 15, 15, 4), '#1d3f9a');
});
